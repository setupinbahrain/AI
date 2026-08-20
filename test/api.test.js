const { spawn } = require("node:child_process");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createServer } = require("node:net");
const test = require("node:test");
const assert = require("node:assert/strict");

const ROOT = join(__dirname, "..");
const EMAIL = process.env.ADMIN_EMAIL || "info@setupinbahrain.com";
const PASSWORD = process.env.ADMIN_PASSWORD || "test-owner-password";

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function waitFor(child, match, ms = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for server start")), ms);
    const onData = (buf) => {
      const text = buf.toString();
      if (match.test(text)) {
        clearTimeout(timer);
        child.stdout.off("data", onData);
        resolve(text);
      }
    };
    child.stdout.on("data", onData);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with ${code}`));
    });
  });
}

async function startApp() {
  const dir = mkdtempSync(join(tmpdir(), "postly-"));
  const port = await freePort();
  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      PORT: String(port),
      ADMIN_EMAIL: EMAIL,
      ADMIN_PASSWORD: PASSWORD,
      APP_SESSION_SECRET: "test-session-secret-postly",
      APP_ENCRYPTION_KEY: "test-encryption-key-postly",
      ALLOW_LOCAL_PUBLISH: "1",
      POSTLY_DATA_DIR: dir,
      POSTLY_DB_PATH: join(dir, "postly.db"),
      TIMEZONE: "Asia/Bahrain",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const errChunks = [];
  child.stderr.on("data", (c) => errChunks.push(c));
  try {
    await waitFor(child, /Postly listening/);
  } catch (error) {
    error.message += `\n${Buffer.concat(errChunks).toString()}`;
    child.kill("SIGTERM");
    throw error;
  }
  return { child, port, dir, logs: errChunks };
}

function stopApp(app) {
  return new Promise((resolve) => {
    app.child.once("exit", () => {
      rmSync(app.dir, { recursive: true, force: true });
      resolve();
    });
    app.child.kill("SIGTERM");
  });
}

async function api(app, path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const res = await fetch(`http://127.0.0.1:${app.port}${path}`, { ...options, headers });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { res, body, setCookie: res.headers.getSetCookie?.() || [] };
}

test("Postly owner login and publishing pipeline", async (t) => {
  const app = await startApp();
  t.after(() => stopApp(app));

  await t.test("health is public", async () => {
    const { res, body } = await api(app, "/api/health");
    assert.equal(res.status, 200);
    assert.equal(body.service, "postly");
    assert.equal(body.ok, true);
  });

  await t.test("workspace page is served", async () => {
    const { res, body } = await api(app, "/");
    assert.equal(res.status, 200);
    assert.match(String(body), /Sign in to Postly/);
  });

  await t.test("rejects a bad password", async () => {
    const { res, body } = await api(app, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: EMAIL, password: "wrong" }),
    });
    assert.equal(res.status, 401);
    assert.equal(body.error, "Invalid email or password.");
  });

  let cookie = "";
  let csrf = "";

  await t.test("signs in as the owner", async () => {
    const { res, body, setCookie } = await api(app, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
    assert.equal(res.status, 200);
    assert.equal(body.user.email, EMAIL);
    assert.equal(body.user.role, "owner");
    csrf = body.csrfToken;
    const raw = setCookie.find((c) => c.startsWith("postly_session=")) || res.headers.get("set-cookie");
    assert.ok(raw, "session cookie is set");
    cookie = raw.split(";")[0];
  });

  const auth = () => ({ Cookie: cookie, "X-CSRF-Token": csrf, "Content-Type": "application/json" });

  await t.test("session returns the signed-in owner", async () => {
    const { body } = await api(app, "/api/session", { headers: { Cookie: cookie } });
    assert.equal(body.setupReady, true);
    assert.equal(body.user.email, EMAIL);
  });

  await t.test("status requires a session", async () => {
    const { res, body } = await api(app, "/api/status");
    assert.equal(res.status, 401);
    assert.equal(body.error, "Sign in is required.");
  });

  let postId;

  await t.test("creates a draft, reviews, and publishes locally", async () => {
    const scheduledFor = new Date(Date.now() + 3600_000).toISOString();
    const created = await api(app, "/api/posts", {
      method: "POST",
      headers: auth(),
      body: JSON.stringify({
        message: "Company formation briefing for founders visiting Manama this month.",
        category: "Educational",
        scheduledFor,
      }),
    });
    assert.equal(created.res.status, 200, JSON.stringify(created.body));
    postId = created.body.post.id;
    assert.equal(created.body.post.status, "draft");
    assert.equal(created.body.post.risk_class, "C");

    const submitted = await api(app, `/api/posts/${postId}/submit`, { method: "POST", headers: auth() });
    assert.equal(submitted.body.post.status, "in_review");

    const approved = await api(app, `/api/posts/${postId}/approve`, { method: "POST", headers: auth() });
    assert.equal(approved.body.post.status, "scheduled");

    const published = await api(app, `/api/posts/${postId}/publish`, { method: "POST", headers: auth() });
    assert.equal(published.res.status, 200, JSON.stringify(published.body));
    assert.equal(published.body.post.status, "published");
    assert.match(published.body.post.facebookPostId, /^local_/);
  });

  await t.test("pauses publishing and records the audit event", async () => {
    const paused = await api(app, "/api/settings/pause", {
      method: "POST",
      headers: auth(),
      body: JSON.stringify({ paused: true }),
    });
    assert.equal(paused.body.settings.publishingPaused, true);
    const status = await api(app, "/api/status", { headers: { Cookie: cookie } });
    assert.equal(status.body.settings.publishingPaused, true);
    assert.ok(status.body.auditEvents.some((e) => e.event === "publishing_paused"));
    await api(app, "/api/settings/pause", {
      method: "POST",
      headers: auth(),
      body: JSON.stringify({ paused: false }),
    });
  });

  await t.test("saves a verified fact and toggles calibration", async () => {
    const missing = await api(app, "/api/facts", { method: "POST", headers: auth(), body: "{}" });
    assert.equal(missing.res.status, 400);

    const saved = await api(app, "/api/facts", {
      method: "POST",
      headers: auth(),
      body: JSON.stringify({
        factKey: "bahrain.govt_fee.total",
        value: "432",
        unit: "BHD",
        aliases: "BHD 432, BD 432",
        sourceUrl: "https://setupinbahrain.com/cr-bahrain/",
        effectiveTo: "2027-12-31",
      }),
    });
    assert.equal(saved.res.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.facts.length, 1);

    const safety = await api(app, "/api/safety-profile", {
      method: "POST",
      headers: auth(),
      body: JSON.stringify({ calibrationMode: false }),
    });
    assert.equal(safety.body.safetyProfile.calibrationMode, false);
  });

  await t.test("pipeline and compliance pages load", async () => {
    const studio = await api(app, "/studio.html");
    const compliance = await api(app, "/compliance.html");
    assert.equal(studio.res.status, 200);
    assert.equal(compliance.res.status, 200);
    assert.match(String(studio.body), /Live Pipeline/);
    assert.match(String(compliance.body), /Fact Ledger/);
  });
});
