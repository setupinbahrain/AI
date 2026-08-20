require("./load-env");
const { mkdirSync } = require("node:fs");
const { dirname, join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const DATA_DIR = process.env.POSTLY_DATA_DIR || join(process.cwd(), "data");
const DB_PATH = process.env.POSTLY_DB_PATH || join(DATA_DIR, "postly.db");

mkdirSync(dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  message TEXT NOT NULL,
  link TEXT DEFAULT '',
  category TEXT DEFAULT 'General',
  campaign TEXT DEFAULT '',
  first_comment TEXT DEFAULT '',
  scheduled_for TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  published_at TEXT,
  facebook_post_id TEXT,
  error TEXT,
  attempts INTEGER DEFAULT 0,
  publishing_started_at TEXT,
  media_url TEXT DEFAULT '',
  risk_class TEXT DEFAULT 'C',
  risk_score INTEGER DEFAULT 100,
  source TEXT DEFAULT 'manual',
  body_hash TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT DEFAULT 'General',
  first_comment TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS facts (
  id TEXT PRIMARY KEY,
  fact_key TEXT NOT NULL,
  value TEXT NOT NULL,
  unit TEXT DEFAULT '',
  aliases TEXT DEFAULT '',
  source_url TEXT NOT NULL,
  effective_to TEXT NOT NULL,
  review_due_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL,
  details TEXT DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  csrf_token TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS page_connection (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_encrypted TEXT NOT NULL,
  connected_at TEXT NOT NULL
);
`);

function now() {
  return new Date().toISOString();
}

function getSetting(key, fallback) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

function setSetting(key, value) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, JSON.stringify(value));
  return value;
}

function audit(event, details = {}) {
  db.prepare("INSERT INTO audit_events (event, details, created_at) VALUES (?, ?, ?)").run(
    event,
    JSON.stringify(details || {}),
    now()
  );
}

function listAudit(limit = 40) {
  return db
    .prepare("SELECT event, details, created_at FROM audit_events ORDER BY id DESC LIMIT ?")
    .all(limit)
    .map((row) => ({
      event: row.event,
      details: JSON.parse(row.details || "{}"),
      createdAt: row.created_at,
    }));
}

if (getSetting("publishingPaused", null) === null) setSetting("publishingPaused", false);
if (getSetting("agentProfile", null) === null) {
  setSetting("agentProfile", {
    mode: "manual",
    websiteUrl: "",
    brandMemory: "",
    topics: "",
    dailyTime: "09:00",
    timezone: process.env.TIMEZONE || "Asia/Bahrain",
    includeTrends: true,
    autoPublish: false,
  });
}
if (getSetting("safetyProfile", null) === null) {
  setSetting("safetyProfile", {
    calibrationMode: true,
    bannedWords: ["delve", "seamless", "robust", "leverage", "unlock", "game-changer", "guaranteed", "100% approval"],
    approvedCtas: ["Talk to our team", "Visit setupinbahrain.com", "Message us to discuss your business"],
    approvedHashtags: ["#BahrainBusiness", "#CompanyFormation", "#SetupInBahrain"],
  });
}

module.exports = { db, now, getSetting, setSetting, audit, listAudit, DB_PATH };
