require("./load-env");
const { createServer } = require("node:http");
const { createReadStream, existsSync, statSync } = require("node:fs");
const { extname, join, normalize } = require("node:path");
const { randomUUID } = require("node:crypto");
const { db, now, getSetting, setSetting, audit, listAudit } = require("./db");
const {
  requiredSecretsReady,
  cookieHeader,
  createSession,
  loadSession,
  destroySession,
  verifyLogin,
} = require("./auth");
const { classify, gatePost } = require("./risk");
const { aiConfigured, draftCaption, generateImage, fetchHeadlines } = require("./ai");
const { metaConfigured, publicPage, connectUrl, exchangeCode } = require("./meta");
const { publishPost, tick } = require("./publisher");

const PUBLIC_DIR = join(process.cwd(), "public");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

function send(res, status, body, headers = {}) {
  const payload = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const base = {
    "Content-Type": typeof body === "object" && !Buffer.isBuffer(body) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; connect-src 'self'",
    ...headers,
  };
  if (typeof payload !== "string" && !Buffer.isBuffer(payload)) {
    // already handled
  }
  res.writeHead(status, base);
  res.end(payload);
}

function jsonError(res, status, error) {
  send(res, status, { error }, { "Content-Type": "application/json; charset=utf-8" });
}

function isSecure(req) {
  return req.headers["x-forwarded-proto"] === "https" || req.socket.encrypted;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        const params = new URLSearchParams(raw);
        resolve(Object.fromEntries(params.entries()));
      }
    });
    req.on("error", reject);
  });
}

function shapePost(row) {
  return {
    id: row.id,
    message: row.message,
    link: row.link || "",
    category: row.category,
    campaign: row.campaign || "",
    first_comment: row.first_comment || "",
    scheduled_for: row.scheduled_for,
    status: row.status,
    created_at: row.created_at,
    published_at: row.published_at,
    facebook_post_id: row.facebook_post_id,
    error: row.error,
    attempts: row.attempts,
    publishing_started_at: row.publishing_started_at,
    media_url: row.media_url || "",
    risk_class: row.risk_class,
    risk_score: row.risk_score,
    source: row.source,
    body_hash: row.body_hash || "",
    scheduledFor: row.scheduled_for,
    createdAt: row.created_at,
    publishedAt: row.published_at,
    facebookPostId: row.facebook_post_id,
    firstComment: row.first_comment || "",
    mediaUrl: row.media_url || "",
  };
}

function analytics() {
  const rows = db.prepare("SELECT status, COUNT(*) AS n FROM posts GROUP BY status").all();
  const counts = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  return {
    total: rows.reduce((s, r) => s + r.n, 0),
    drafts: counts.draft || 0,
    awaitingApproval: counts.in_review || 0,
    scheduled: counts.scheduled || 0,
    published: counts.published || 0,
    failed: counts.failed || 0,
  };
}

function listPosts() {
  return db.prepare("SELECT * FROM posts ORDER BY created_at DESC").all().map(shapePost);
}

function listFacts() {
  return db.prepare("SELECT * FROM facts ORDER BY created_at DESC").all();
}

function listTemplates() {
  return db.prepare("SELECT * FROM templates ORDER BY created_at DESC").all();
}

function requireUser(req, res) {
  const session = loadSession(req.headers.cookie || "");
  if (!session) {
    jsonError(res, 401, "Sign in is required.");
    return null;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    const token = req.headers["x-csrf-token"];
    if (!token || token !== session.csrfToken) {
      jsonError(res, 403, "Invalid CSRF token.");
      return null;
    }
  }
  return session;
}

async function handleApi(req, res, url) {
  const path = url.pathname;

  if (path === "/api/health" && req.method === "GET") {
    return send(res, 200, { ok: true, service: "postly", time: now() });
  }

  if (path === "/api/session" && req.method === "GET") {
    const session = loadSession(req.headers.cookie || "");
    return send(res, 200, {
      setupReady: requiredSecretsReady(),
      user: session ? { email: session.email, role: "owner" } : null,
      csrfToken: session ? session.csrfToken : null,
    });
  }

  if (path === "/api/auth/login" && req.method === "POST") {
    if (!requiredSecretsReady()) return jsonError(res, 503, "Configure ADMIN_EMAIL, ADMIN_PASSWORD, and APP_SESSION_SECRET on the server first.");
    const body = await readBody(req);
    if (!verifyLogin(body.email, body.password)) return jsonError(res, 401, "Invalid email or password.");
    const session = createSession(String(body.email).trim().toLowerCase());
    audit("signed_in", { email: session.email });
    return send(
      res,
      200,
      { user: { email: session.email, role: "owner" }, csrfToken: session.csrfToken },
      { "Set-Cookie": cookieHeader(session.id, isSecure(req)) }
    );
  }

  if (path === "/api/auth/logout" && req.method === "POST") {
    destroySession(req.headers.cookie || "");
    return send(res, 200, { ok: true });
  }

  const session = requireUser(req, res);
  if (!session) return;

  if (path === "/api/status" && req.method === "GET") {
    return send(res, 200, {
      configured: metaConfigured(),
      aiConfigured: aiConfigured(),
      page: publicPage(),
      settings: { publishingPaused: Boolean(getSetting("publishingPaused", false)) },
      agentProfile: getSetting("agentProfile"),
      templates: listTemplates(),
      analytics: analytics(),
      posts: listPosts(),
      auditEvents: listAudit(),
    });
  }

  if (path === "/api/settings/pause" && req.method === "POST") {
    const body = await readBody(req);
    const paused = Boolean(body.paused);
    setSetting("publishingPaused", paused);
    audit(paused ? "publishing_paused" : "publishing_resumed", {});
    return send(res, 200, { settings: { publishingPaused: paused } });
  }

  if (path === "/api/agent/profile" && req.method === "POST") {
    const body = await readBody(req);
    const current = getSetting("agentProfile");
    const profile = {
      mode: body.mode === "automatic" ? "automatic" : "manual",
      websiteUrl: String(body.websiteUrl || ""),
      brandMemory: String(body.brandMemory || ""),
      topics: String(body.topics || ""),
      dailyTime: String(body.dailyTime || "09:00"),
      timezone: String(body.timezone || current.timezone || "Asia/Bahrain"),
      includeTrends: Boolean(body.includeTrends),
      autoPublish: Boolean(body.autoPublish),
    };
    setSetting("agentProfile", profile);
    audit("agent_profile_saved", { mode: profile.mode });
    return send(res, 200, { profile });
  }

  if (path === "/api/ai/draft" && req.method === "POST") {
    const body = await readBody(req);
    const brief = String(body.brief || body.aiBrief || body.existingCaption || "").trim();
    if (!brief) return jsonError(res, 400, "Describe what you want the post to say.");
    const profile = getSetting("agentProfile");
    const caption = await draftCaption({
      brief,
      category: body.category,
      campaign: body.campaign,
      existingCaption: body.existingCaption,
      brandMemory: profile.brandMemory,
      topics: profile.topics,
    });
    return send(res, 200, { caption });
  }

  if (path === "/api/agent/generate" && req.method === "POST") {
    const body = await readBody(req);
    const profile = getSetting("agentProfile");
    const brief = [profile.brandMemory, profile.topics, profile.websiteUrl].filter(Boolean).join("\n") || "Company formation in Bahrain.";
    let trend = "";
    if (profile.includeTrends) {
      const headlines = await fetchHeadlines(profile.topics);
      trend = headlines[0] || "";
    }
    const caption = await draftCaption({
      brief: trend ? `${brief}\nTrend to acknowledge carefully: ${trend}` : brief,
      category: "Educational",
      brandMemory: profile.brandMemory,
      topics: profile.topics,
    });
    let mediaUrl = "";
    if (body.createImage !== false && aiConfigured()) {
      mediaUrl = await generateImage(caption.slice(0, 400));
    }
    const scheduledFor = body.scheduledFor || new Date(Date.now() + 3600_000).toISOString();
    const post = insertPost({
      message: caption,
      category: "Educational",
      scheduledFor,
      source: "agent",
      mediaUrl,
    });
    return send(res, 200, { post: shapePost(post), trend });
  }

  if (path === "/api/templates" && req.method === "POST") {
    const body = await readBody(req);
    if (!body.name || !body.message) return jsonError(res, 400, "Template name and caption are required.");
    const row = {
      id: randomUUID(),
      name: String(body.name),
      message: String(body.message),
      category: String(body.category || "General"),
      first_comment: String(body.firstComment || body.first_comment || ""),
      created_at: now(),
    };
    db.prepare(
      "INSERT INTO templates (id, name, message, category, first_comment, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(row.id, row.name, row.message, row.category, row.first_comment, row.created_at);
    return send(res, 200, { template: row });
  }

  if (path === "/api/facts" && req.method === "GET") {
    return send(res, 200, { facts: listFacts(), safetyProfile: getSetting("safetyProfile") });
  }

  if (path === "/api/facts" && req.method === "POST") {
    const body = await readBody(req);
    const factKey = body.factKey || body.fact_key;
    const value = body.value;
    const sourceUrl = body.sourceUrl || body.source_url;
    const effectiveTo = body.effectiveTo || body.effective_to;
    if (!factKey || !value || !sourceUrl || !effectiveTo) {
      return jsonError(res, 400, "Fact key, value, source URL, and expiry date are required.");
    }
    const row = {
      id: randomUUID(),
      fact_key: String(factKey),
      value: String(value),
      unit: String(body.unit || ""),
      aliases: String(body.aliases || ""),
      source_url: String(sourceUrl),
      effective_to: String(effectiveTo),
      review_due_at: body.reviewDueAt || body.review_due_at || null,
      created_at: now(),
    };
    db.prepare(
      `INSERT INTO facts (id, fact_key, value, unit, aliases, source_url, effective_to, review_due_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(row.id, row.fact_key, row.value, row.unit, row.aliases, row.source_url, row.effective_to, row.review_due_at, row.created_at);
    audit("fact_saved", { factKey: row.fact_key });
    return send(res, 200, { fact: row, facts: listFacts(), safetyProfile: getSetting("safetyProfile") });
  }

  if (path === "/api/safety-profile" && req.method === "POST") {
    const body = await readBody(req);
    const current = getSetting("safetyProfile");
    const safetyProfile = {
      ...current,
      calibrationMode: body.calibrationMode !== undefined ? Boolean(body.calibrationMode) : current.calibrationMode,
    };
    if (Array.isArray(body.bannedWords)) safetyProfile.bannedWords = body.bannedWords;
    if (Array.isArray(body.approvedCtas)) safetyProfile.approvedCtas = body.approvedCtas;
    if (Array.isArray(body.approvedHashtags)) safetyProfile.approvedHashtags = body.approvedHashtags;
    setSetting("safetyProfile", safetyProfile);
    audit("safety_profile_updated", { calibrationMode: safetyProfile.calibrationMode });
    return send(res, 200, { safetyProfile });
  }

  if (path === "/api/posts" && req.method === "POST") {
    const body = await readBody(req);
    if (!String(body.message || "").trim()) return jsonError(res, 400, "A caption is required.");
    if (!body.scheduledFor && !body.scheduled_for) return jsonError(res, 400, "Schedule a date and time for this draft.");
    const when = new Date(body.scheduledFor || body.scheduled_for);
    if (Number.isNaN(when.getTime())) return jsonError(res, 400, "Schedule a date and time for this draft.");
    const post = insertPost({ ...body, scheduledFor: when.toISOString() });
    audit("draft_created", { id: post.id });
    return send(res, 200, { post: shapePost(post) });
  }

  const action = path.match(/^\/api\/posts\/([^/]+)\/(submit|approve|request_changes|publish|retry)$/);
  if (action && req.method === "POST") {
    const [, id, verb] = action;
    const post = db.prepare("SELECT * FROM posts WHERE id = ?").get(id);
    if (!post) return jsonError(res, 404, "Post not found.");
    if (verb === "submit") {
      db.prepare("UPDATE posts SET status = ? WHERE id = ?").run("in_review", id);
      audit("submitted", { id });
    } else if (verb === "request_changes") {
      db.prepare("UPDATE posts SET status = ? WHERE id = ?").run("needs_revision", id);
      audit("changes_requested", { id });
    } else if (verb === "approve") {
      const safety = getSetting("safetyProfile");
      const gated = gatePost(post, { facts: listFacts(), safetyProfile: safety });
      if (!gated.ok && gated.status === "blocked") {
        db.prepare("UPDATE posts SET status = ?, error = ?, risk_class = ?, risk_score = ? WHERE id = ?").run(
          "blocked",
          gated.error,
          gated.risk_class,
          gated.risk_score,
          id
        );
        return jsonError(res, 409, gated.error);
      }
      db.prepare("UPDATE posts SET status = ?, error = NULL WHERE id = ?").run("scheduled", id);
      audit("approved", { id });
    } else if (verb === "publish" || verb === "retry") {
      try {
        await publishPost(id);
      } catch (error) {
        return jsonError(res, error.status || 502, error.message);
      }
    }
    return send(res, 200, { post: shapePost(db.prepare("SELECT * FROM posts WHERE id = ?").get(id)) });
  }

  if (path === "/api/meta/connect" && req.method === "GET") {
    if (!metaConfigured()) return jsonError(res, 400, "Add META_APP_ID and META_APP_SECRET on the server first.");
    res.writeHead(302, { Location: connectUrl(session.csrfToken), "Cache-Control": "no-store" });
    return res.end();
  }

  if (path === "/api/meta/callback" && req.method === "GET") {
    try {
      if (url.searchParams.get("error")) throw new Error(url.searchParams.get("error_description") || "Facebook connection failed.");
      const code = url.searchParams.get("code");
      if (!code) throw new Error("Facebook did not return an authorization code.");
      await exchangeCode(code);
      res.writeHead(302, { Location: "/index.html?meta=connected", "Cache-Control": "no-store" });
      return res.end();
    } catch (error) {
      const loc = `/index.html?meta=error&message=${encodeURIComponent(error.message)}`;
      res.writeHead(302, { Location: loc, "Cache-Control": "no-store" });
      return res.end();
    }
  }

  return jsonError(res, 404, "Not found.");
}

function insertPost(body) {
  const safety = getSetting("safetyProfile");
  const facts = listFacts();
  const classed = classify(body.message, { facts, safetyProfile: safety });
  const scheduled = body.scheduledFor || body.scheduled_for;
  const scheduledIso = scheduled ? new Date(scheduled).toISOString() : null;
  const row = {
    id: randomUUID(),
    message: String(body.message),
    link: String(body.link || ""),
    category: String(body.category || "General"),
    campaign: String(body.campaign || ""),
    first_comment: String(body.firstComment || body.first_comment || ""),
    scheduled_for: scheduledIso,
    status: "draft",
    created_at: now(),
    published_at: null,
    facebook_post_id: null,
    error: null,
    attempts: 0,
    publishing_started_at: null,
    media_url: String(body.mediaUrl || body.media_url || ""),
    risk_class: classed.risk_class,
    risk_score: classed.risk_score,
    source: String(body.source || "manual"),
    body_hash: "",
  };
  db.prepare(
    `INSERT INTO posts (
      id, message, link, category, campaign, first_comment, scheduled_for, status, created_at,
      published_at, facebook_post_id, error, attempts, publishing_started_at, media_url,
      risk_class, risk_score, source, body_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    row.id,
    row.message,
    row.link,
    row.category,
    row.campaign,
    row.first_comment,
    row.scheduled_for,
    row.status,
    row.created_at,
    row.published_at,
    row.facebook_post_id,
    row.error,
    row.attempts,
    row.publishing_started_at,
    row.media_url,
    row.risk_class,
    row.risk_score,
    row.source,
    row.body_hash
  );
  return row;
}

async function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";
  const safe = normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
  const file = join(PUBLIC_DIR, safe);
  if (!file.startsWith(PUBLIC_DIR) || !existsSync(file) || statSync(file).isDirectory()) {
    return jsonError(res, 404, "Not found.");
  }
  const type = TYPES[extname(file).toLowerCase()] || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; connect-src 'self'",
    "Cache-Control": extname(file) === ".html" ? "no-store, max-age=0" : "no-store",
  });
  createReadStream(file).pipe(res);
}

async function onRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
    if (req.method === "GET" || req.method === "HEAD") return await serveStatic(req, res, url);
    return jsonError(res, 404, "Not found.");
  } catch (error) {
    if (!res.headersSent) jsonError(res, error.status || 500, error.status ? error.message : "Unexpected server error.");
  }
}

function start(port = Number(process.env.PORT) || 3847) {
  const server = createServer((req, res) => {
    onRequest(req, res);
  });
  const timer = setInterval(() => tick().catch(() => undefined), 15_000);
  if (timer.unref) timer.unref();
  return new Promise((resolve) => {
    server.listen(port, "0.0.0.0", () => resolve({ server, port }));
  });
}

if (require.main === module) {
  start().then(({ port }) => {
    process.stdout.write(`Postly listening on http://127.0.0.1:${port}\n`);
  });
}

module.exports = { start, insertPost };
