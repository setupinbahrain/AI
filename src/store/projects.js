// src/store/projects.js — per-site persistent memory ("the app memorises every project").
// A Project is keyed by normalized origin. It remembers business NAP ground truth,
// audit/fix/content history, score trend, detected server stack (NEVER credentials),
// user check-overrides, remembered content-brief details, and auditor observations.
// See ARCHITECTURE.md — "Project memory".

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'data', 'projects');

const CREDENTIAL_KEYS = new Set(['privateKey', 'passphrase', 'sessionId', 'apiKey', 'anthropicApiKey', 'psiApiKey']);

function ensureDir() {
  try { fs.mkdirSync(DIR, { recursive: true }); } catch { /* surfaced on write */ }
}
ensureDir();

function atomicWrite(file, value) {
  ensureDir();
  const tmp = path.join(DIR, `.${path.basename(file)}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/** Deep-copy while dropping credential-shaped keys anywhere in the tree. */
function scrub(value) {
  try {
    const json = JSON.stringify(value, (k, v) => (CREDENTIAL_KEYS.has(k) ? undefined : v));
    return json === undefined ? null : JSON.parse(json);
  } catch { return null; }
}

export function slugForOrigin(origin) {
  try {
    const u = new URL(origin);
    return u.hostname.replace(/^www\./, '').toLowerCase().replace(/[^a-z0-9.-]/g, '-');
  } catch {
    return String(origin).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '-').replace(/\/.*$/, '');
  }
}

function file(slug) { return path.join(DIR, `${slug}.json`); }

function blank(origin, slug) {
  const now = new Date().toISOString();
  return {
    id: slug,
    slug,
    origin,
    name: slug,
    createdAt: now,
    updatedAt: now,
    business: { name: '', category: '', phone: '', address: '', city: '', region: '', country: '', sameAs: [] },
    server: { host: '', port: 22, username: '', stack: null },
    settings: {},
    auditIds: [],
    fixReportIds: [],
    contentIds: [],
    lastAuditId: null,
    lastCrawlAt: null,
    checkOverrides: {},
    memory: {
      scoreHistory: [],
      contentBrief: { neighborhoods: [], landmarks: [], staff: [], uniqueFacts: [], testimonials: [] },
      observations: [],
      notes: [],
    },
  };
}

export function getOrCreateProject(origin) {
  const slug = slugForOrigin(origin);
  const existing = readJson(file(slug));
  if (existing) return existing;
  const p = blank(origin, slug);
  atomicWrite(file(slug), p);
  return p;
}

export function getProject(idOrSlug) {
  const slug = String(idOrSlug || '').toLowerCase().replace(/[^a-z0-9.-]/g, '-');
  if (!slug || slug.includes('..')) return null;
  return readJson(file(slug));
}

export function listProjects() {
  let names = [];
  try { names = fs.readdirSync(DIR); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!n.endsWith('.json') || n.startsWith('.')) continue;
    const p = readJson(path.join(DIR, n));
    if (!p) continue;
    const hist = p.memory?.scoreHistory || [];
    out.push({
      id: p.id, slug: p.slug, origin: p.origin, name: p.name,
      lastAuditId: p.lastAuditId, lastCrawlAt: p.lastCrawlAt,
      audits: (p.auditIds || []).length,
      overrides: Object.keys(p.checkOverrides || {}).length,
      trend: hist.slice(-12).map((h) => ({ at: h.at, total: h.total })),
    });
  }
  out.sort((a, b) => String(b.lastCrawlAt || '').localeCompare(String(a.lastCrawlAt || '')));
  return out;
}

function save(p) {
  p.updatedAt = new Date().toISOString();
  atomicWrite(file(p.slug), scrub(p));
  return p;
}

function isPlainObject(v) { return v && typeof v === 'object' && !Array.isArray(v); }

function deepMerge(target, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (CREDENTIAL_KEYS.has(k)) continue;
    if (isPlainObject(v) && isPlainObject(target[k])) deepMerge(target[k], v);
    else target[k] = v;
  }
  return target;
}

export function updateProject(idOrSlug, patch) {
  const p = getProject(idOrSlug);
  if (!p) return null;
  const safePatch = scrub(patch) || {};
  // Never let a patch overwrite structural/history fields wholesale.
  delete safePatch.id; delete safePatch.slug; delete safePatch.createdAt;
  delete safePatch.auditIds; delete safePatch.fixReportIds; delete safePatch.contentIds;
  delete safePatch.checkOverrides; delete safePatch.memory;
  deepMerge(p, safePatch);
  if (isPlainObject(patch?.memory) && Array.isArray(patch.memory.notes)) {
    for (const n of patch.memory.notes) {
      if (n && typeof n.text === 'string' && n.text.trim()) {
        p.memory.notes.push({ at: new Date().toISOString(), text: n.text.trim().slice(0, 2000), source: 'user' });
      }
    }
  }
  return save(p);
}

function observe(p, text) {
  p.memory.observations.push({ at: new Date().toISOString(), text: String(text).slice(0, 500) });
  if (p.memory.observations.length > 200) p.memory.observations = p.memory.observations.slice(-200);
}

export function recordAudit(project, audit) {
  const p = getProject(project.slug) || project;
  if (!p.auditIds.includes(audit.id)) p.auditIds.push(audit.id);
  const prev = p.memory.scoreHistory[p.memory.scoreHistory.length - 1] || null;
  const total = audit.score?.total ?? null;
  const p0Fails = audit.results?.filter((r) => r.priority === 'P0' && r.result?.status === 'fail').length ?? null;
  const p1Fails = audit.results?.filter((r) => r.priority === 'P1' && r.result?.status === 'fail').length ?? null;
  p.memory.scoreHistory.push({ auditId: audit.id, at: audit.finishedAt || new Date().toISOString(), total, p0Fails, p1Fails });
  if (p.memory.scoreHistory.length > 100) p.memory.scoreHistory = p.memory.scoreHistory.slice(-100);
  p.lastAuditId = audit.id;
  p.lastCrawlAt = audit.finishedAt || new Date().toISOString();
  if (prev && total != null && prev.total != null) {
    const delta = Math.round((total - prev.total) * 10) / 10;
    if (Math.abs(delta) >= 10 || (p0Fails != null && prev.p0Fails != null && p0Fails !== prev.p0Fails)) {
      observe(p, `Audit ${audit.id}: score ${prev.total} -> ${total} (${delta >= 0 ? '+' : ''}${delta}), P0 fails ${prev.p0Fails} -> ${p0Fails}.`);
    }
  } else if (total != null) {
    observe(p, `First audit ${audit.id}: score ${total}, ${p0Fails} P0 fails across ${audit.pagesAudited} pages.`);
  }
  // Remember business fields the audit ran with (they become the project's ground truth defaults).
  const biz = audit.options?.business;
  if (isPlainObject(biz)) {
    for (const [k, v] of Object.entries(biz)) {
      if (typeof v === 'string' && v.trim() && k in p.business) p.business[k] = v.trim();
      if (k === 'sameAs' && Array.isArray(v)) p.business.sameAs = [...new Set([...(p.business.sameAs || []), ...v])];
    }
  }
  return save(p);
}

export function recordFixReport(project, report) {
  const p = getProject(project.slug) || project;
  if (report?.id && !p.fixReportIds.includes(report.id)) p.fixReportIds.push(report.id);
  const applied = (report?.results || []).filter((r) => r.ok).length;
  const failed = (report?.results || []).filter((r) => r && r.ok === false).length;
  observe(p, `Fix run ${report?.id || '?'}: ${applied} action(s) applied${failed ? `, ${failed} failed` : ''}.`);
  return save(p);
}

export function recordServer(project, { host, port, username, stack }) {
  const p = getProject(project.slug) || project;
  // Coordinates + detected stack only. NEVER key material (scrub() also enforces this).
  p.server = {
    host: String(host || ''), port: Number(port) || 22, username: String(username || ''),
    stack: scrub(stack) || null,
  };
  if (stack?.webserver || stack?.cms) {
    observe(p, `Server detected: ${stack.webserver || 'unknown webserver'}${stack.cms && stack.cms !== 'unknown' ? ` + ${stack.cms}` : ''}${stack.wpCli ? ' (wp-cli available)' : ''}.`);
  }
  return save(p);
}

export function recordContent(project, record) {
  const p = getProject(project.slug) || project;
  if (record?.id && !p.contentIds.includes(record.id)) p.contentIds.push(record.id);
  return save(p);
}

export function rememberBrief(project, brief) {
  if (!isPlainObject(brief)) return project;
  const p = getProject(project.slug) || project;
  const mem = p.memory.contentBrief;
  for (const k of ['neighborhoods', 'landmarks', 'staff', 'uniqueFacts', 'testimonials']) {
    if (Array.isArray(brief[k]) && brief[k].length) {
      mem[k] = [...new Set([...(mem[k] || []), ...brief[k].map((x) => String(x).trim()).filter(Boolean)])].slice(0, 50);
    }
  }
  return save(p);
}

const OVERRIDE_STATUSES = new Set(['not_applicable', 'accepted_risk']);

export function setCheckOverride(idOrSlug, checkId, { status, note }) {
  const p = getProject(idOrSlug);
  if (!p) return null;
  const id = Number(checkId);
  if (!Number.isInteger(id) || id < 1 || id > 752) return null;
  if (!OVERRIDE_STATUSES.has(status)) return null;
  p.checkOverrides[id] = { status, note: String(note || '').slice(0, 500), at: new Date().toISOString() };
  observe(p, `Check ${id} marked ${status}${note ? `: "${String(note).slice(0, 80)}"` : ''}.`);
  return save(p);
}

export function clearCheckOverride(idOrSlug, checkId) {
  const p = getProject(idOrSlug);
  if (!p) return null;
  delete p.checkOverrides[Number(checkId)];
  return save(p);
}

/**
 * Post-audit pass: overridden checks become not_applicable, carrying the user's
 * note, and are excluded from scoring (the caller re-scores after this).
 * Returns the count of applied overrides.
 */
export function applyOverrides(project, results) {
  const overrides = project?.checkOverrides || {};
  let applied = 0;
  for (const r of results) {
    const ov = overrides[r.id];
    if (!ov) continue;
    r.result = {
      id: r.id,
      status: 'not_applicable',
      evidence: `Project memory: marked ${ov.status.replace('_', ' ')} on ${ov.at?.slice(0, 10) || '?'}${ov.note ? ` — "${ov.note}"` : ''}. Clear the override in the Projects view to re-enable this check.`,
      affected: [],
      metrics: null,
      overridden: true,
    };
    applied++;
  }
  return applied;
}

/** Check ids the engine may skip entirely on future audits (no probes, no API calls). */
export function overriddenCheckIds(project) {
  return Object.keys(project?.checkOverrides || {}).map(Number);
}
