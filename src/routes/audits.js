// src/routes/audits.js — audit jobs, listing, re-audit, compare.
// Heavy modules (crawler, engine, compare, llm client) are imported dynamically
// inside handlers so the server boots and serves the UI even if one has a bug.

import { Router } from 'express';
import { db, newId } from '../store/db.js';
import * as projects from '../store/projects.js';

const router = Router();

// ---------------------------------------------------------------------------
// in-memory job map + crawl LRU
// ---------------------------------------------------------------------------

const jobs = new Map(); // id -> {id, state:'running'|'done'|'error', progress:{done,total,message}, result, error}

function makeJob(id) {
  const job = { id, state: 'running', progress: { done: 0, total: 0, message: 'Queued' }, result: null, error: null };
  jobs.set(id, job);
  // keep the map bounded
  if (jobs.size > 200) {
    for (const key of jobs.keys()) {
      if (jobs.size <= 100) break;
      const j = jobs.get(key);
      if (j && j.state !== 'running') jobs.delete(key);
    }
  }
  return job;
}

// last 5 {auditId, crawl, audit} pairs for cheap incremental re-audits
const crawlLru = [];
function lruPush(entry) {
  const i = crawlLru.findIndex((e) => e.auditId === entry.auditId);
  if (i >= 0) crawlLru.splice(i, 1);
  crawlLru.push(entry);
  while (crawlLru.length > 5) crawlLru.shift();
}
function lruGet(auditId) {
  return crawlLru.find((e) => e.auditId === auditId) || null;
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

async function importModule(spec, name) {
  try {
    return await import(spec);
  } catch (e) {
    const err = new Error(`Module error in ${name}: ${(e && e.message) || e}`);
    err.status = 500;
    throw err;
  }
}

function progressUpdater(job) {
  return (ev) => {
    try {
      if (!ev || typeof ev !== 'object') return;
      if (typeof ev.done === 'number' && Number.isFinite(ev.done)) job.progress.done = ev.done;
      if (typeof ev.total === 'number' && Number.isFinite(ev.total)) job.progress.total = ev.total;
      if (typeof ev.message === 'string' && ev.message) job.progress.message = ev.message;
      else if (ev.type === 'page' && ev.url) job.progress.message = `Fetched ${ev.url}`;
      else if (ev.type === 'warn' && ev.url) job.progress.message = `Warning on ${ev.url}`;
    } catch {
      // progress must never break the job
    }
  };
}

async function buildLlm(settings) {
  // LLM is optional: a broken/absent client module degrades to null.
  try {
    const mod = await import('../ai/client.js');
    if (typeof mod.createLlmClient !== 'function') return null;
    return mod.createLlmClient({
      apiKey: settings.anthropicApiKey || null,
      model: settings.model || 'claude-sonnet-5',
      maxCallsPerAudit: Number(settings.llmBudget) || 10,
    });
  } catch {
    return null;
  }
}

function pagesInventory(crawl) {
  if (!crawl || !Array.isArray(crawl.pages)) return [];
  return crawl.pages
    .filter((p) => p && typeof p === 'object')
    .map((p) => ({ url: p.url ?? null, status: p.status ?? null, contentHash: p.contentHash ?? null }));
}

function hasBusinessData(b) {
  return b && typeof b === 'object' && Object.values(b).some((v) => typeof v === 'string' && v.trim());
}

/**
 * Project-memory post-pass: apply remembered check overrides, re-score, stamp
 * projectId, and record the audit into the project's history. Never throws.
 */
async function applyProjectMemory(project, audit) {
  try {
    if (!project) return;
    audit.projectId = project.slug;
    const overridden = projects.applyOverrides(project, audit.results);
    if (overridden > 0) {
      const { scoreAudit } = await import('../audit/scoring.js');
      audit.score = scoreAudit(audit.results);
      audit.overriddenChecks = overridden;
    }
    projects.recordAudit(project, audit);
  } catch {
    // memory must never break an audit
  }
}

function changedCheckIdsFor(auditId) {
  const set = new Set();
  let reports = [];
  try {
    reports = db.listFixReports(auditId) || [];
  } catch {
    reports = [];
  }
  for (const r of reports) {
    const ids = Array.isArray(r.checkIds) ? r.checkIds : [];
    for (const cid of ids) {
      const n = Number(cid);
      if (Number.isFinite(n)) set.add(n);
    }
    if (!ids.length && r.planId) {
      try {
        const plan = db.getPlan(r.planId);
        for (const item of (plan && plan.items) || []) {
          for (const cid of item.checkIds || []) {
            const n = Number(cid);
            if (Number.isFinite(n)) set.add(n);
          }
        }
      } catch {
        // ignore missing plans
      }
    }
  }
  return [...set];
}

// ---------------------------------------------------------------------------
// async job runners
// ---------------------------------------------------------------------------

async function runAuditJob(job, { auditId, url, options }) {
  try {
    const settings = db.getSettings();
    const llm = await buildLlm(settings);
    const { crawlSite } = await importModule('../crawler/crawler.js', 'src/crawler/crawler.js');
    const { runAudit } = await importModule('../audit/engine.js', 'src/audit/engine.js');
    const onProgress = progressUpdater(job);

    // Project memory: every origin gets a persistent project; its remembered
    // business NAP is the default ground truth for byte-compare checks.
    let project = null;
    try { project = projects.getOrCreateProject(url); } catch { project = null; }

    job.progress.message = 'Crawling site…';
    const crawl = await crawlSite(url, { maxPages: Number(options.maxPages) || 150 }, onProgress);

    job.progress.message = 'Running 752 checks…';
    const business =
      (hasBusinessData(options.business) ? options.business : null) ||
      (hasBusinessData(project?.business) ? project.business : null) ||
      (hasBusinessData(settings.business) ? settings.business : null);
    const audit = await runAudit(
      crawl,
      {
        llm,
        psiApiKey: settings.psiApiKey || null,
        business,
        skipCheckIds: projects.overriddenCheckIds(project),
      },
      onProgress
    );

    audit.id = auditId;
    if (!audit.url) audit.url = url;
    try {
      audit.llmStats = llm && typeof llm.stats === 'function' ? llm.stats() : null;
    } catch {
      audit.llmStats = null;
    }
    audit.pages = pagesInventory(crawl);
    if (!audit.options || typeof audit.options !== 'object') {
      audit.options = { maxPages: Number(options.maxPages) || 150 };
    }
    await applyProjectMemory(project, audit);
    lruPush({ auditId, crawl, audit });
    db.saveAudit(audit);
    job.result = { auditId, projectId: audit.projectId || null };
    job.state = 'done';
    job.progress.message = 'Done';
  } catch (e) {
    job.state = 'error';
    job.error = (e && e.message) || 'Audit failed';
    job.progress.message = 'Failed';
  }
}

async function runReauditJob(job, { base, baseId, mode, auditId }) {
  try {
    const settings = db.getSettings();
    const llm = await buildLlm(settings);
    const { crawlSite } = await importModule('../crawler/crawler.js', 'src/crawler/crawler.js');
    const { runAudit } = await importModule('../audit/engine.js', 'src/audit/engine.js');
    const onProgress = progressUpdater(job);
    const baseOptions = (base && base.options) || {};

    let project = null;
    try { project = projects.getOrCreateProject(base.url); } catch { project = null; }

    // Fresh crawl either way — the fetcher's disk cache revalidates unchanged
    // pages cheaply, so an incremental re-crawl is inexpensive.
    job.progress.message = mode === 'incremental' ? 'Re-crawling (revalidating cache)…' : 'Crawling site…';
    const crawl = await crawlSite(base.url, { maxPages: Number(baseOptions.maxPages) || 150 }, onProgress);

    let incremental = null;
    if (mode === 'incremental') {
      const cached = lruGet(baseId);
      const previousAudit = (cached && cached.audit) || base;
      const changedCheckIds = changedCheckIdsFor(baseId);
      if (changedCheckIds.length > 0) {
        incremental = { previousAudit, changedCheckIds };
        job.progress.message = `Re-running ${changedCheckIds.length} changed check(s)…`;
      } else {
        job.progress.message = 'No applied fixes found — running a full re-audit…';
      }
    } else {
      job.progress.message = 'Running 752 checks…';
    }

    const audit = await runAudit(
      crawl,
      {
        llm,
        psiApiKey: settings.psiApiKey || null,
        business:
          (hasBusinessData(baseOptions.business) ? baseOptions.business : null) ||
          (hasBusinessData(project?.business) ? project.business : null) ||
          (hasBusinessData(settings.business) ? settings.business : null),
        skipCheckIds: projects.overriddenCheckIds(project),
        incremental,
      },
      onProgress
    );

    audit.id = auditId;
    if (!audit.url) audit.url = base.url;
    audit.reauditOf = baseId;
    try {
      audit.llmStats = llm && typeof llm.stats === 'function' ? llm.stats() : null;
    } catch {
      audit.llmStats = null;
    }
    audit.pages = pagesInventory(crawl);
    if (!audit.options || typeof audit.options !== 'object') {
      audit.options = { maxPages: Number(baseOptions.maxPages) || 150 };
    }
    await applyProjectMemory(project, audit);
    lruPush({ auditId, crawl, audit });
    db.saveAudit(audit);
    job.result = { auditId, reauditOf: baseId, projectId: audit.projectId || null };
    job.state = 'done';
    job.progress.message = 'Done';
  } catch (e) {
    job.state = 'error';
    job.error = (e && e.message) || 'Re-audit failed';
    job.progress.message = 'Failed';
  }
}

// ---------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------

// POST /api/audits {url, options} -> {jobId, auditId}
router.post('/audits', wrap(async (req, res) => {
  const body = req.body || {};
  const url = typeof body.url === 'string' ? body.url.trim() : '';
  let parsed = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
    return res.status(400).json({ error: 'A valid http:// or https:// URL is required' });
  }
  const options = body.options && typeof body.options === 'object' ? body.options : {};
  const auditId = newId('aud');
  const jobId = newId('job');
  const job = makeJob(jobId);
  res.json({ jobId, auditId });
  runAuditJob(job, { auditId, url: parsed.href, options });
}));

// GET /api/jobs/:id
router.get('/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({ id: job.id, state: job.state, progress: job.progress, result: job.result, error: job.error });
});

// GET /api/audits — list summaries
router.get('/audits', (req, res) => {
  res.json(db.listAudits());
});

// GET /api/audits/:id — full audit
router.get('/audits/:id', (req, res) => {
  const audit = db.getAudit(req.params.id);
  if (!audit) return res.status(404).json({ error: 'Audit not found' });
  res.json(audit);
});

// POST /api/audits/:id/reaudit {mode:'full'|'incremental'} -> {jobId, auditId}
router.post('/audits/:id/reaudit', wrap(async (req, res) => {
  const baseId = req.params.id;
  const base = db.getAudit(baseId);
  if (!base) return res.status(404).json({ error: 'Audit not found' });
  if (!base.url) return res.status(400).json({ error: 'Stored audit has no URL to re-crawl' });
  const mode = req.body && req.body.mode === 'incremental' ? 'incremental' : 'full';
  const auditId = newId('aud');
  const jobId = newId('job');
  const job = makeJob(jobId);
  res.json({ jobId, auditId });
  runReauditJob(job, { base, baseId, mode, auditId });
}));

// GET /api/compare?before=&after=
router.get('/compare', wrap(async (req, res) => {
  const beforeId = String(req.query.before || '');
  const afterId = String(req.query.after || '');
  const before = db.getAudit(beforeId);
  const after = db.getAudit(afterId);
  if (!before) return res.status(404).json({ error: `Audit not found: ${beforeId || '(missing ?before=)'}` });
  if (!after) return res.status(404).json({ error: `Audit not found: ${afterId || '(missing ?after=)'}` });
  const { compareAudits } = await importModule('../audit/compare.js', 'src/audit/compare.js');
  res.json(compareAudits(before, after));
}));

export default router;
