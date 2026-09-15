import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId, nowIso, parseJson } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
export function dataDir() {
  return process.env.AUTHORITY_DATA_DIR || path.join(ROOT, 'data');
}

let db;

export function dbPath() {
  fs.mkdirSync(dataDir(), { recursive: true });
  return path.join(dataDir(), 'authority.sqlite');
}

export function getDb() {
  if (db) return db;
  db = new DatabaseSync(dbPath());
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schema);
  return db;
}

export function resetDb() {
  if (db) {
    db.close();
    db = null;
  }
  const file = dbPath();
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const target = suffix ? file + suffix : file;
    if (fs.existsSync(target)) fs.unlinkSync(target);
  }
  return getDb();
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

export function rowTo(object) {
  if (!object) return null;
  const out = { ...object };
  for (const [key, value] of Object.entries(out)) {
    if (key.endsWith('_json') && typeof value === 'string') {
      out[key.replace(/_json$/, '')] = parseJson(value, null);
    }
  }
  return out;
}

export function all(sql, params = []) {
  const bound = params.map((value) => (value === undefined ? null : value));
  return getDb().prepare(sql).all(...bound).map(rowTo);
}

export function one(sql, params = []) {
  const bound = params.map((value) => (value === undefined ? null : value));
  return rowTo(getDb().prepare(sql).get(...bound));
}

export function run(sql, params = []) {
  const bound = params.map((value) => (value === undefined ? null : value));
  return getDb().prepare(sql).run(...bound);
}

export function audit({ actor = 'system', role = 'SYSTEM', action, projectId = null, entityType = null, entityId = null, details = null, authorizationId = null }) {
  run(
    `INSERT INTO audit_log (id, at, actor, role, action, project_id, entity_type, entity_id, details_json, authorization_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId('aud'), nowIso(), actor, role, action, projectId, entityType, entityId, JSON.stringify(details), authorizationId],
  );
}

export function setConnector(name, status, notes = '') {
  const existing = one('SELECT id FROM connectors WHERE name = ?', [name]);
  if (existing) {
    run('UPDATE connectors SET status = ?, last_verified_at = ?, notes = ? WHERE name = ?', [status, nowIso(), notes, name]);
  } else {
    run(
      'INSERT INTO connectors (id, name, status, last_verified_at, notes) VALUES (?, ?, ?, ?, ?)',
      [newId('con'), name, status, nowIso(), notes],
    );
  }
}

export { ROOT };
