// src/store/db.js — JSON file persistence for Local Pack Auditor.
// - data/ auto-created (audits, plans, reports, content)
// - atomic writes (tmp + rename), no external DB
// - audits stripped of bulky crawl data (results + score + stats + pages inventory only)
// - defensively scrubs credential-shaped keys before anything hits disk

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = path.join(ROOT, 'data');
const DIRS = {
  audits: path.join(DATA, 'audits'),
  plans: path.join(DATA, 'plans'),
  reports: path.join(DATA, 'reports'),
  content: path.join(DATA, 'content'),
};
const AUDIT_INDEX = path.join(DIRS.audits, 'index.json');
const SETTINGS_FILE = path.join(DATA, 'settings.json');

function ensureDirs() {
  try {
    fs.mkdirSync(DATA, { recursive: true });
    for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true });
  } catch {
    // best effort; individual writes will surface real problems
  }
}
ensureDirs();

// ---------------------------------------------------------------------------
// low-level helpers
// ---------------------------------------------------------------------------

const SAFE_ID = /^[A-Za-z0-9_.-]+$/;

export function newId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function safeId(id) {
  const s = String(id == null ? '' : id);
  return SAFE_ID.test(s) && !s.includes('..') ? s : null;
}

function atomicWriteJson(file, value) {
  ensureDirs();
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function listDirJson(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (!name.endsWith('.json') || name === 'index.json' || name.startsWith('.')) continue;
    const parsed = readJson(path.join(dir, name), null);
    if (parsed && typeof parsed === 'object') out.push(parsed);
  }
  return out;
}

// ---------------------------------------------------------------------------
// credential scrubbing — NEVER persist key material
// ---------------------------------------------------------------------------

const CREDENTIAL_KEYS = ['privateKey', 'passphrase', 'sessionId'];

/** Deep-copies `value`, removing privateKey/passphrase/sessionId keys anywhere in the tree. */
export function scrubCredentials(value) {
  try {
    const json = JSON.stringify(value, (k, v) => (CREDENTIAL_KEYS.includes(k) ? undefined : v));
    return json === undefined ? null : JSON.parse(json);
  } catch {
    return deepScrub(value, new WeakSet());
  }
}

function deepScrub(value, seen) {
  if (value == null || typeof value !== 'object') {
    return typeof value === 'function' ? undefined : value;
  }
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) return value.map((v) => deepScrub(v, seen));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (CREDENTIAL_KEYS.includes(k)) continue;
    if (typeof v === 'function') continue;
    out[k] = deepScrub(v, seen);
  }
  return out;
}

function sanitizeAuditOptions(options) {
  if (!options || typeof options !== 'object') return {};
  const drop = new Set([
    'llm', 'apiKey', 'anthropicApiKey', 'psiApiKey',
    'privateKey', 'passphrase', 'incremental',
  ]);
  const out = {};
  for (const [k, v] of Object.entries(options)) {
    if (drop.has(k) || typeof v === 'function') continue;
    out[k] = v;
  }
  const scrubbed = scrubCredentials(out);
  if (options.incremental) scrubbed.incrementalMode = true;
  return scrubbed;
}

// ---------------------------------------------------------------------------
// audits
// ---------------------------------------------------------------------------

function readAuditIndex() {
  const idx = readJson(AUDIT_INDEX, []);
  return Array.isArray(idx) ? idx : [];
}

function saveAudit(a) {
  if (!a || typeof a !== 'object') return null;
  const id = safeId(a.id) || newId('aud');
  const pages = Array.isArray(a.pages)
    ? a.pages
        .filter((p) => p && typeof p === 'object')
        .map((p) => ({ url: p.url ?? null, status: p.status ?? null, contentHash: p.contentHash ?? null }))
    : [];
  // STRIP bulky crawl data: only the fields below are persisted.
  const record = {
    id,
    url: a.url || null,
    projectId: a.projectId || null,
    overriddenChecks: Number.isFinite(a.overriddenChecks) ? a.overriddenChecks : 0,
    startedAt: a.startedAt || null,
    finishedAt: a.finishedAt || null,
    reauditOf: a.reauditOf || null,
    options: sanitizeAuditOptions(a.options),
    crawlStats: scrubCredentials(a.crawlStats) || null,
    pagesAudited: Number.isFinite(a.pagesAudited) ? a.pagesAudited : pages.length,
    llmStats: scrubCredentials(a.llmStats) || null,
    score: scrubCredentials(a.score) || null,
    results: Array.isArray(a.results) ? scrubCredentials(a.results) : [],
    pages,
  };
  atomicWriteJson(path.join(DIRS.audits, `${id}.json`), record);

  const index = readAuditIndex().filter((e) => e && e.id !== id);
  index.push({
    id,
    url: record.url,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    scoreTotal: record.score && Number.isFinite(record.score.total) ? record.score.total : null,
    pages: record.pagesAudited,
    reauditOf: record.reauditOf,
  });
  index.sort((x, y) => String(y.startedAt || '').localeCompare(String(x.startedAt || '')));
  atomicWriteJson(AUDIT_INDEX, index);
  return record;
}

function getAudit(id) {
  const s = safeId(id);
  if (!s) return null;
  return readJson(path.join(DIRS.audits, `${s}.json`), null);
}

function listAudits() {
  return readAuditIndex();
}

function saveCrawlSummary(auditId, summary) {
  const s = safeId(auditId);
  if (!s) return null;
  const record = { auditId: s, savedAt: new Date().toISOString(), summary: scrubCredentials(summary) };
  atomicWriteJson(path.join(DIRS.audits, `${s}.crawl.json`), record);
  return record;
}

// ---------------------------------------------------------------------------
// fix plans & fix reports
// ---------------------------------------------------------------------------

function savePlan(p) {
  if (!p || typeof p !== 'object') return null;
  const id = safeId(p.id) || newId('plan');
  const record = scrubCredentials({ ...p, id }) || { id };
  record.id = id;
  record.savedAt = new Date().toISOString();
  atomicWriteJson(path.join(DIRS.plans, `${id}.json`), record);
  return record;
}

function getPlan(id) {
  const s = safeId(id);
  if (!s) return null;
  return readJson(path.join(DIRS.plans, `${s}.json`), null);
}

function saveFixReport(r) {
  if (!r || typeof r !== 'object') return null;
  const id = safeId(r.id) || newId('rep');
  const record = scrubCredentials({ ...r, id }) || { id };
  record.id = id;
  record.savedAt = new Date().toISOString();
  atomicWriteJson(path.join(DIRS.reports, `${id}.json`), record);
  return record;
}

function getFixReport(id) {
  const s = safeId(id);
  if (!s) return null;
  return readJson(path.join(DIRS.reports, `${s}.json`), null);
}

function listFixReports(auditId) {
  const all = listDirJson(DIRS.reports);
  const filtered = auditId ? all.filter((r) => r.auditId === auditId) : all;
  filtered.sort((a, b) => String(a.appliedAt || a.savedAt || '').localeCompare(String(b.appliedAt || b.savedAt || '')));
  return filtered;
}

// ---------------------------------------------------------------------------
// content
// ---------------------------------------------------------------------------

function saveContent(c) {
  if (!c || typeof c !== 'object') return null;
  const id = safeId(c.id) || newId('con');
  const record = scrubCredentials({ ...c, id }) || { id };
  record.id = id;
  if (!record.createdAt) record.createdAt = new Date().toISOString();
  atomicWriteJson(path.join(DIRS.content, `${id}.json`), record);
  return record;
}

function getContent(id) {
  const s = safeId(id);
  if (!s) return null;
  return readJson(path.join(DIRS.content, `${s}.json`), null);
}

function listContent() {
  const all = listDirJson(DIRS.content);
  all.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return all;
}

// ---------------------------------------------------------------------------
// settings
// ---------------------------------------------------------------------------

const DEFAULT_SETTINGS = {
  anthropicApiKey: '',
  psiApiKey: '',
  model: 'claude-sonnet-5',
  llmBudget: 10,
  business: { name: '', category: '', phone: '', address: '', city: '', region: '', country: '', url: '' },
};

function getSettings() {
  const stored = readJson(SETTINGS_FILE, {}) || {};
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    business: { ...DEFAULT_SETTINGS.business, ...(stored.business || {}) },
  };
}

function saveSettings(s) {
  const current = getSettings();
  const incoming = s && typeof s === 'object' ? s : {};
  const merged = {
    ...current,
    ...incoming,
    business: { ...current.business, ...(incoming.business || {}) },
  };
  // settings hold API keys on purpose, but never SSH material
  delete merged.privateKey;
  delete merged.passphrase;
  delete merged.sessionId;
  atomicWriteJson(SETTINGS_FILE, merged);
  return merged;
}

// ---------------------------------------------------------------------------

export const db = {
  saveAudit,
  getAudit,
  listAudits,
  saveCrawlSummary,
  savePlan,
  getPlan,
  saveFixReport,
  getFixReport,
  listFixReports,
  saveContent,
  getContent,
  listContent,
  getSettings,
  saveSettings,
};

export default db;
