// src/audit/engine.js — audit engine core.
// Iterates the full 752-check registry in id order, runs the matching checker
// (when one exists), normalizes every result to the CheckResult shape, and
// returns the Audit object defined in ARCHITECTURE.md.

import registry, { registryById } from '../registry/index.js';
import { scoreAudit } from './scoring.js';

const CHECKER_FILES = [
  './checkers/technical.js',
  './checkers/onpage.js',
  './checkers/schema.js',
  './checkers/ai-layer.js',
  './checkers/local.js',
  './checkers/performance.js',
];

const CHECK_TIMEOUT_MS = 60_000;
const AFFECTED_CAP = 50;
const EVIDENCE_CAP = 700;
const VALID_STATUSES = new Set(['pass', 'fail', 'warn', 'needs_data', 'not_applicable']);

// ---------------------------------------------------------------------------
// Checker loading. The six checker files are authored by other agents and may
// be missing or broken at any point in time; a dynamic import wrapped in
// try/catch means one bad file can never take the engine down — it just
// yields a warning and its checks fall back to needs_data.
// ---------------------------------------------------------------------------

let loadPromise = null;

async function loadCheckerMaps() {
  if (!loadPromise) {
    loadPromise = doLoadCheckerMaps().then((loaded) => {
      // If not a single checker module could be loaded, do not cache the
      // failure — a later call retries (files may appear after first import).
      if (loaded.modulesLoaded === 0) loadPromise = null;
      return loaded;
    });
  }
  return loadPromise;
}

async function doLoadCheckerMaps() {
  const merged = new Map();
  const warnings = [];
  let modulesLoaded = 0;
  for (const file of CHECKER_FILES) {
    let mod = null;
    try {
      mod = await import(file);
      modulesLoaded += 1;
    } catch (err) {
      warnings.push(`Checker module ${file} failed to load: ${err && err.message ? err.message : String(err)}`);
      continue;
    }
    const map = mod ? mod.checkers : null;
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
      warnings.push(`Checker module ${file} has no valid named export "checkers" (expected plain object {id: asyncFn})`);
      continue;
    }
    for (const key of Object.keys(map)) {
      const id = Number(key);
      const fn = map[key];
      if (!Number.isInteger(id) || id < 1) {
        warnings.push(`Checker module ${file} exports non-numeric checker id "${key}"; skipped`);
        continue;
      }
      if (typeof fn !== 'function') {
        warnings.push(`Checker module ${file} exports non-function for id ${id}; skipped`);
        continue;
      }
      if (merged.has(id)) {
        warnings.push(`Duplicate checker for id ${id} in ${file}; first registration wins`);
        continue;
      }
      if (!registryById.has(id)) {
        warnings.push(`Checker module ${file} registers id ${id} which is not in the registry; skipped`);
        continue;
      }
      merged.set(id, fn);
    }
  }
  return { checkers: merged, warnings, modulesLoaded };
}

/**
 * Merged Map<checkId, asyncFn> from all six checker files.
 * Async because checker files are loaded lazily (never at import time);
 * `await listCheckers()` always yields the Map.
 */
export async function listCheckers() {
  const { checkers } = await loadCheckerMaps();
  return new Map(checkers);
}

// ---------------------------------------------------------------------------
// Helpers handed to every checker via ctx.helpers
// ---------------------------------------------------------------------------

function norm(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    const u = new URL(url);
    u.hash = '';
    let path = u.pathname || '/';
    if (path.length > 1) path = path.replace(/\/+$/, '');
    if (path === '/') path = '';
    return `${u.protocol}//${u.hostname.toLowerCase()}${u.port ? ':' + u.port : ''}${path}${u.search}`;
  } catch {
    return String(url).split('#')[0].replace(/\/+$/, '').toLowerCase();
  }
}

function bareHost(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function buildHelpers(crawl) {
  const pages = Array.isArray(crawl.pages)
    ? crawl.pages.filter((p) => p && p.isHtml && p.doc)
    : [];
  const rootCandidates = [crawl.finalOrigin, crawl.origin, crawl.startUrl]
    .filter(Boolean)
    .map((u) => norm(u));
  const homepage = pages.find((p) => rootCandidates.includes(norm(p.url))) || pages[0] || null;
  const siteHost = bareHost(crawl.finalOrigin || crawl.origin || crawl.startUrl || '');
  const sameSite = (url) => {
    const h = bareHost(url);
    return h !== null && siteHost !== null && (h === siteHost || h.endsWith('.' + siteHost));
  };
  return { pages, homepage, norm, sameSite };
}

// ---------------------------------------------------------------------------
// Result normalization
// ---------------------------------------------------------------------------

function capEvidence(text) {
  const s = typeof text === 'string' ? text : String(text ?? '');
  return s.length > EVIDENCE_CAP ? s.slice(0, EVIDENCE_CAP - 1) + '…' : s;
}

function normalizeAffected(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const a of list) {
    if (out.length >= AFFECTED_CAP) break;
    if (typeof a === 'string') out.push({ url: a, note: '' });
    else if (a && typeof a === 'object') out.push({ url: String(a.url || ''), note: String(a.note || '') });
  }
  return out;
}

function normalizeSingle(entry, raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      id: entry.id,
      status: 'needs_data',
      evidence: 'Checker returned no result. ' + (entry.howToCheck || ''),
      affected: [],
      metrics: null,
    };
  }
  let status = raw.status;
  let evidence = typeof raw.evidence === 'string' ? raw.evidence : '';
  if (!VALID_STATUSES.has(status)) {
    evidence = `Checker returned invalid status "${String(status)}". ${evidence}`.trim();
    status = 'needs_data';
  }
  if (!evidence) evidence = `No evidence provided (status: ${status}).`;
  return {
    id: entry.id,
    status,
    evidence: capEvidence(evidence),
    affected: normalizeAffected(raw.affected),
    metrics: raw.metrics && typeof raw.metrics === 'object' ? raw.metrics : null,
  };
}

function mergePageResults(entry, items) {
  const list = items.filter((r) => r && typeof r === 'object');
  if (list.length === 0) {
    return {
      id: entry.id,
      status: 'needs_data',
      evidence: 'Checker returned an empty page-result set.',
      affected: [],
      metrics: null,
    };
  }
  const normalized = list.map((r) => normalizeSingle(entry, r));
  const counts = { pass: 0, fail: 0, warn: 0, needs_data: 0, not_applicable: 0 };
  for (const r of normalized) counts[r.status] += 1;
  const total = normalized.length;

  let status;
  if (counts.fail > 0) status = 'fail';
  else if (counts.warn > 0) status = 'warn';
  else if (counts.pass > 0) status = 'pass';
  else if (counts.not_applicable === total) status = 'not_applicable';
  else status = 'needs_data';

  const affected = [];
  const order = ['fail', 'warn', 'needs_data', 'pass', 'not_applicable'];
  for (const st of order) {
    for (const r of normalized) {
      if (r.status !== st) continue;
      for (const a of r.affected) {
        if (affected.length >= AFFECTED_CAP) break;
        affected.push(a);
      }
      if (affected.length >= AFFECTED_CAP) break;
    }
    if (affected.length >= AFFECTED_CAP) break;
  }

  let evidence;
  if (status === 'fail' || status === 'warn') {
    const samples = [];
    const primary = counts.fail > 0 ? 'fail' : 'warn';
    for (const r of normalized) {
      if (r.status === primary && samples.length < 3 && r.evidence) samples.push(r.evidence);
    }
    const parts = [];
    if (counts.fail > 0) parts.push(`${counts.fail}/${total} pages fail`);
    if (counts.warn > 0) parts.push(`${counts.warn}/${total} pages warn`);
    evidence = `${parts.join(', ')}: ${samples.join(' | ')}`;
  } else if (status === 'pass') {
    evidence = `All ${total} evaluated page${total === 1 ? '' : 's'} pass.`;
  } else if (status === 'not_applicable') {
    evidence = `Not applicable on all ${total} evaluated pages.`;
  } else {
    evidence = `Could not evaluate any of ${total} pages. ${normalized[0].evidence || ''}`.trim();
  }

  return {
    id: entry.id,
    status,
    evidence: capEvidence(evidence),
    affected,
    metrics: {
      pagesEvaluated: total,
      pagesPass: counts.pass,
      pagesFail: counts.fail,
      pagesWarn: counts.warn,
    },
  };
}

function normalizeAny(entry, raw) {
  return Array.isArray(raw) ? mergePageResults(entry, raw) : normalizeSingle(entry, raw);
}

// ---------------------------------------------------------------------------
// Timeout wrapper
// ---------------------------------------------------------------------------

function withTimeout(promise, ms, id) {
  let timer = null;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`check ${id} timed out after ${ms}ms`)), ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// ---------------------------------------------------------------------------
// Safe options subset for persistence (never key material, never client objects)
// ---------------------------------------------------------------------------

function safeOptions(options) {
  return {
    llmConfigured: Boolean(options && options.llm),
    psiConfigured: Boolean(options && options.psiApiKey),
    business: options && options.business ? options.business : null,
    incremental: options && options.incremental
      ? {
          previousAuditId: options.incremental.previousAudit && options.incremental.previousAudit.id
            ? options.incremental.previousAudit.id
            : null,
          changedCheckIds: Array.isArray(options.incremental.changedCheckIds)
            ? options.incremental.changedCheckIds.slice(0, 1000)
            : [],
        }
      : null,
  };
}

function makeAuditId() {
  return `audit_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------------------
// runAudit
// ---------------------------------------------------------------------------

/**
 * Run the full (or incremental) audit over a CrawlResult.
 * @param {object} crawl CrawlResult from src/crawler/crawler.js
 * @param {object} options { llm, psiApiKey, incremental:{previousAudit, changedCheckIds}|null, business|null }
 * @param {function} onProgress ({type:'check', done, total, id}) every 10 checks
 * @returns {Promise<object>} Audit per ARCHITECTURE.md
 */
export async function runAudit(crawl, options = {}, onProgress) {
  const startedAt = new Date().toISOString();
  const safeCrawl = crawl && typeof crawl === 'object' ? crawl : {};
  const { checkers, warnings: loadWarnings } = await loadCheckerMaps();
  const warnings = [...loadWarnings];

  const helpers = buildHelpers(safeCrawl);

  // Incremental setup: previous results for ids NOT in changedCheckIds are
  // copied; ids in the set — and any id lacking a previous result — re-run.
  const inc = options && options.incremental ? options.incremental : null;
  let changedSet = null;
  const prevById = new Map();
  if (inc && inc.previousAudit) {
    changedSet = new Set((Array.isArray(inc.changedCheckIds) ? inc.changedCheckIds : []).map(Number));
    const prevResults = Array.isArray(inc.previousAudit.results) ? inc.previousAudit.results : [];
    for (const row of prevResults) {
      if (!row) continue;
      const res = row.result && typeof row.result === 'object'
        ? row.result
        : (VALID_STATUSES.has(row.status) ? row : null);
      const id = res && Number.isInteger(res.id) ? res.id : (Number.isInteger(row.id) ? row.id : null);
      if (res && id !== null && VALID_STATUSES.has(res.status)) prevById.set(id, res);
    }
  }

  // Project-memory frugality: overridden check ids are skipped outright —
  // their checkers never run, so no probes or API calls are spent on them.
  const skipSet = new Set(
    (Array.isArray(options.skipCheckIds) ? options.skipCheckIds : []).map(Number).filter(Number.isInteger)
  );

  const resultsMap = new Map(); // id -> CheckResult, ascending — earlier results visible to later checkers
  const resultsOut = [];
  const total = registry.length;
  let done = 0;

  for (const entry of registry) {
    let result;
    const copyPrevious = changedSet !== null && !changedSet.has(entry.id) && prevById.has(entry.id);
    if (skipSet.has(entry.id)) {
      result = {
        id: entry.id,
        status: 'not_applicable',
        evidence: 'Skipped by project memory override (no checks or probes were run for this id).',
        affected: [],
        metrics: null,
        overridden: true,
      };
    } else if (copyPrevious) {
      result = normalizeSingle(entry, prevById.get(entry.id));
    } else {
      const fn = checkers.get(entry.id);
      if (typeof fn === 'function') {
        try {
          const ctx = { crawl: safeCrawl, registryEntry: entry, options, helpers, results: resultsMap };
          const raw = await withTimeout(Promise.resolve().then(() => fn(ctx)), CHECK_TIMEOUT_MS, entry.id);
          result = normalizeAny(entry, raw);
        } catch (err) {
          result = {
            id: entry.id,
            status: 'needs_data',
            evidence: 'Checker error: ' + (err && err.message ? err.message : String(err)),
            affected: [],
            metrics: null,
          };
        }
      } else {
        const prefix = entry.detection === 'assisted' ? 'Requires external data. ' : 'Manual review. ';
        result = {
          id: entry.id,
          status: 'needs_data',
          evidence: capEvidence(prefix + (entry.howToCheck || '')),
          affected: [],
          metrics: null,
        };
      }
    }

    resultsMap.set(entry.id, result);
    resultsOut.push({ ...entry, result });
    done += 1;
    if (typeof onProgress === 'function' && (done % 10 === 0 || done === total)) {
      try {
        onProgress({ type: 'check', done, total, id: entry.id });
      } catch {
        /* progress callbacks must never break the audit */
      }
    }
  }

  const score = scoreAudit(resultsOut);
  const finishedAt = new Date().toISOString();

  return {
    id: makeAuditId(),
    url: safeCrawl.startUrl || safeCrawl.finalOrigin || safeCrawl.origin || '',
    startedAt,
    finishedAt,
    options: safeOptions(options),
    crawlStats: safeCrawl.stats || {},
    pagesAudited: helpers.pages.length,
    results: resultsOut,
    score,
    warnings,
  };
}
