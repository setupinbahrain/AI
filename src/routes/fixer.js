// src/routes/fixer.js — SSH remediation bot routes.
// Security model: private keys/passphrases live ONLY inside the fixer's
// in-memory session map. This router never logs them, never persists them,
// and never echoes them back. Anything persisted via the store is recursively
// scrubbed of privateKey/passphrase/sessionId keys first.

import { Router } from 'express';
import { db, newId, scrubCredentials } from '../store/db.js';
import * as projects from '../store/projects.js';

/** Resolve the project an audit belongs to (by projectId, falling back to its URL). */
function projectForAudit(audit) {
  try {
    if (audit && audit.projectId) {
      const p = projects.getProject(audit.projectId);
      if (p) return p;
    }
    if (audit && audit.url) return projects.getOrCreateProject(audit.url);
  } catch { /* memory must never break fixer routes */ }
  return null;
}

const router = Router();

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

function shortMessage(e, fallback) {
  const m = (e && e.message) || fallback || 'Unknown error';
  return String(m).slice(0, 300);
}

// POST /api/fixer/sessions {host,port,username,privateKey,passphrase}
// -> {sessionId, stack}  (connects + detects; key NEVER echoed or stored)
router.post('/sessions', wrap(async (req, res) => {
  const b = req.body || {};
  const host = typeof b.host === 'string' ? b.host.trim() : '';
  const username = typeof b.username === 'string' ? b.username.trim() : '';
  const privateKey = typeof b.privateKey === 'string' ? b.privateKey : '';
  const passphrase = typeof b.passphrase === 'string' && b.passphrase ? b.passphrase : undefined;
  const port = Number(b.port) || 22;
  if (!host || !username || !privateKey) {
    return res.status(400).json({ error: 'host, username and privateKey are required' });
  }

  const ssh = await importModule('../fixer/ssh.js', 'src/fixer/ssh.js');
  const detect = await importModule('../fixer/detect.js', 'src/fixer/detect.js');

  let sessionId = null;
  try {
    const created = ssh.createSession({ host, port, username, privateKey, passphrase });
    sessionId = created && created.sessionId;
    if (!sessionId) throw new Error('createSession did not return a sessionId');
    await ssh.connect(sessionId);
  } catch (e) {
    if (sessionId) {
      try { ssh.closeSession(sessionId); } catch { /* already closed */ }
    }
    return res.status(400).json({ error: `SSH connection failed: ${shortMessage(e, 'authentication error')}` });
  }

  let stack = null;
  try {
    stack = await detect.detectStack(sessionId);
  } catch (e) {
    stack = { webserver: 'unknown', cms: 'unknown', error: `Stack detection failed: ${shortMessage(e)}` };
  }
  res.json({ sessionId, stack });
}));

// DELETE /api/fixer/sessions/:id
router.delete('/sessions/:id', wrap(async (req, res) => {
  const ssh = await importModule('../fixer/ssh.js', 'src/fixer/ssh.js');
  try {
    ssh.closeSession(req.params.id);
  } catch {
    // closing an unknown/expired session is fine
  }
  res.json({ ok: true });
}));

// POST /api/fixer/plan {sessionId, auditId} -> FixPlan (dry-run)
router.post('/plan', wrap(async (req, res) => {
  const b = req.body || {};
  const sessionId = typeof b.sessionId === 'string' ? b.sessionId : '';
  if (!sessionId) return res.status(400).json({ error: 'sessionId is required' });
  const audit = db.getAudit(String(b.auditId || ''));
  if (!audit) return res.status(404).json({ error: 'Audit not found' });

  const { buildPlan } = await importModule('../fixer/planner.js', 'src/fixer/planner.js');
  let plan;
  try {
    plan = await buildPlan(sessionId, audit);
  } catch (e) {
    return res.status(400).json({ error: `Could not build plan: ${shortMessage(e)}` });
  }
  if (!plan || typeof plan !== 'object') plan = { items: [], skipped: [] };
  if (!plan.id) plan.id = newId('plan');
  plan.auditId = audit.id;

  // Persist a scrubbed copy only (no privateKey/passphrase/sessionId on disk).
  db.savePlan(scrubCredentials({ ...plan }));

  // Project memory: remember server coordinates + detected stack (never keys),
  // so the SSH form prefills next time and only the key needs pasting.
  try {
    const project = projectForAudit(audit);
    if (project) {
      const ssh = await importModule('../fixer/ssh.js', 'src/fixer/ssh.js');
      const sess = typeof ssh.getSession === 'function' ? ssh.getSession(sessionId) : null;
      if (sess && sess.host) {
        projects.recordServer(project, { host: sess.host, port: sess.port, username: sess.username, stack: sess.stack || null });
      }
    }
  } catch { /* never break the plan response */ }

  res.json(plan);
}));

// POST /api/fixer/apply {sessionId, planId, only?} -> FixReport
router.post('/apply', wrap(async (req, res) => {
  const b = req.body || {};
  const sessionId = typeof b.sessionId === 'string' ? b.sessionId : '';
  if (!sessionId) return res.status(400).json({ error: 'sessionId is required' });
  const plan = db.getPlan(String(b.planId || ''));
  if (!plan) return res.status(404).json({ error: 'Plan not found' });
  const only = Array.isArray(b.only) && b.only.length ? b.only : null;

  const { applyPlan } = await importModule('../fixer/planner.js', 'src/fixer/planner.js');
  let report;
  try {
    report = await applyPlan(sessionId, plan, { only });
  } catch (e) {
    return res.status(400).json({ error: `Apply failed: ${shortMessage(e)}` });
  }
  if (!report || typeof report !== 'object') report = { planId: plan.id, results: [], backups: [], errors: [] };
  report.id = report.id || newId('rep');
  report.planId = report.planId || plan.id;
  report.auditId = plan.auditId || null;

  // Which check ids were touched (drives incremental re-audits).
  const appliedActionIds = new Set(only || ((plan.items || []).map((i) => i && i.actionId)));
  const checkIds = new Set();
  for (const item of plan.items || []) {
    if (!item || !appliedActionIds.has(item.actionId)) continue;
    for (const cid of item.checkIds || []) {
      const n = Number(cid);
      if (Number.isFinite(n)) checkIds.add(n);
    }
  }
  report.checkIds = [...checkIds];

  db.saveFixReport(scrubCredentials({ ...report }));

  // Project memory: log the fix run into the site's history.
  try {
    const audit = report.auditId ? db.getAudit(report.auditId) : null;
    const project = projectForAudit(audit);
    if (project) projects.recordFixReport(project, report);
  } catch { /* never break the apply response */ }

  res.json(report);
}));

// POST /api/fixer/rollback {sessionId, reportId}
router.post('/rollback', wrap(async (req, res) => {
  const b = req.body || {};
  const sessionId = typeof b.sessionId === 'string' ? b.sessionId : '';
  if (!sessionId) return res.status(400).json({ error: 'sessionId is required' });
  const report = db.getFixReport(String(b.reportId || ''));
  if (!report) return res.status(404).json({ error: 'Fix report not found' });

  const { rollback } = await importModule('../fixer/planner.js', 'src/fixer/planner.js');
  let result;
  try {
    result = await rollback(sessionId, report);
  } catch (e) {
    return res.status(400).json({ error: `Rollback failed: ${shortMessage(e)}` });
  }
  res.json({ ok: true, result: scrubCredentials(result) ?? null });
}));

export default router;
