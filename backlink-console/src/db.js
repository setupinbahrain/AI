import Database from 'better-sqlite3';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data.sqlite');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  domain TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS backlinks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  target_url TEXT,                -- specific page linked to, if known
  anchor TEXT,                    -- last seen anchor text
  status TEXT NOT NULL DEFAULT 'unchecked',  -- unchecked | live | lost | unreachable
  reason TEXT,                    -- page_404 | link_removed | nofollow_flip | unreachable | anchor_changed (advisory)
  dofollow INTEGER,               -- 1/0/NULL(unknown)
  http_status INTEGER,
  toxicity INTEGER,               -- 0-100
  toxicity_reasons TEXT,          -- JSON array of strings
  outreach_status TEXT NOT NULL DEFAULT 'none', -- none | queued | contacted | recovered | ignored
  notes TEXT,
  first_seen TEXT NOT NULL DEFAULT (datetime('now')),
  last_checked TEXT,
  last_change TEXT,
  UNIQUE(project_id, source_url)
);

CREATE TABLE IF NOT EXISTS checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  backlink_id INTEGER NOT NULL REFERENCES backlinks(id) ON DELETE CASCADE,
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL,
  reason TEXT,
  dofollow INTEGER,
  http_status INTEGER,
  anchor TEXT
);

CREATE TABLE IF NOT EXISTS index_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'own',        -- own (IndexNow-eligible) | backlink (verify-only)
  state TEXT NOT NULL DEFAULT 'queued',    -- queued | submitted | delivered | bot_verified | failed
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

/** IndexNow key: generated once, served at /<key>.txt so hosts we own can verify. */
export function indexNowKey() {
  let key = getSetting('indexnow_key');
  if (!key) {
    key = randomBytes(16).toString('hex');
    setSetting('indexnow_key', key);
  }
  return key;
}
