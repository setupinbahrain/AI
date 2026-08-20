const { createHmac, randomBytes, timingSafeEqual, scryptSync, createCipheriv, createDecipheriv } = require("node:crypto");
const { db, now } = require("./db");

const SESSION_DAYS = 7;

function requiredSecretsReady() {
  return Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD && process.env.APP_SESSION_SECRET);
}

function sign(value) {
  return createHmac("sha256", process.env.APP_SESSION_SECRET || "dev-insecure")
    .update(value)
    .digest("base64url");
}

function cookieHeader(id, secure) {
  const token = `${id}.${sign(id)}`;
  const parts = [
    `postly_session=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${SESSION_DAYS * 86400}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function readSessionId(cookieHeader) {
  const raw = parseCookies(cookieHeader).postly_session;
  if (!raw || !raw.includes(".")) return null;
  const [id, sig] = raw.split(".");
  const expected = sign(id);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return id;
}

function purgeExpired() {
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now());
}

function createSession(email) {
  purgeExpired();
  const id = randomBytes(16).toString("hex");
  const csrfToken = randomBytes(24).toString("base64url");
  const created = now();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  db.prepare(
    "INSERT INTO sessions (id, csrf_token, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)"
  ).run(id, csrfToken, email, created, expires);
  return { id, csrfToken, email };
}

function loadSession(cookieHeader) {
  const id = readSessionId(cookieHeader);
  if (!id) return null;
  const row = db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
  if (!row || row.expires_at < now()) return null;
  return { id: row.id, csrfToken: row.csrf_token, email: row.email };
}

function destroySession(cookieHeader) {
  const id = readSessionId(cookieHeader);
  if (id) db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function verifyLogin(email, password) {
  if (!requiredSecretsReady()) return false;
  const emailOk = safeEqual(String(email || "").trim().toLowerCase(), String(process.env.ADMIN_EMAIL).trim().toLowerCase());
  const passOk = safeEqual(String(password || ""), process.env.ADMIN_PASSWORD);
  return emailOk && passOk;
}

function encryptionKey() {
  const raw = process.env.APP_ENCRYPTION_KEY || process.env.APP_SESSION_SECRET || "dev-insecure";
  return scryptSync(raw, "postly-page-token", 32);
}

function encrypt(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64url");
}

function decrypt(payload) {
  const buf = Buffer.from(payload, "base64url");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

module.exports = {
  requiredSecretsReady,
  cookieHeader,
  createSession,
  loadSession,
  destroySession,
  verifyLogin,
  encrypt,
  decrypt,
};
