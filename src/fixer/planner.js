// Fix planner: audit findings -> dry-run FixPlan -> apply -> FixReport -> rollback.
// Only whitelisted modules from fixes/index.js ever run. The returned FixPlan
// carries sessionId for the caller's convenience; the server strips it before
// persisting (credentials/session handles never reach the store).

import crypto from 'node:crypto';
import { makeFacade, getSession, exec } from './ssh.js';
import { detectStack } from './detect.js';
import { fixModules } from './fixes/index.js';

function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

async function stackFor(sessionId) {
  const sess = getSession(sessionId);
  if (sess.stack) return sess.stack;
  return detectStack(sessionId);
}

/**
 * buildPlan(sessionId, audit) -> FixPlan
 * { id, sessionId, host, createdAt, items:[{...planItem, moduleId, actionId}], skipped:[{checkId, reason}] }
 */
export async function buildPlan(sessionId, audit) {
  const sess = getSession(sessionId);
  const stack = await stackFor(sessionId);

  const failing = ((audit && audit.results) || []).filter(
    (r) => r && r.result && r.result.status === 'fail' && r.autoFix
  );

  const groups = new Map();
  for (const f of failing) {
    if (!groups.has(f.autoFix)) groups.set(f.autoFix, []);
    groups.get(f.autoFix).push(f);
  }

  const items = [];
  const skipped = [];
  const usedActionIds = new Set();
  let counter = 0;

  for (const [moduleId, findings] of groups) {
    const mod = fixModules[moduleId];
    if (!mod || typeof mod.plan !== 'function') {
      for (const f of findings) skipped.push({ checkId: f.id, reason: `No fix module registered for '${moduleId}'` });
      continue;
    }

    let planned = [];
    try {
      planned = (await mod.plan({ findings, stack, session: makeFacade(sessionId), audit })) || [];
    } catch (err) {
      for (const f of findings) skipped.push({ checkId: f.id, reason: `${moduleId}.plan failed: ${String((err && err.message) || err)}` });
      continue;
    }

    const covered = new Set();
    for (const a of planned) {
      if (!a) continue;
      if (a.skipped) {
        skipped.push({ checkId: a.checkId != null ? a.checkId : null, reason: a.reason || `${moduleId}: skipped` });
        if (a.checkId != null) covered.add(a.checkId);
        continue;
      }
      counter += 1;
      let actionId = `${moduleId}:${a.actionId != null ? a.actionId : counter}`;
      while (usedActionIds.has(actionId)) actionId = `${actionId}-${counter}`;
      usedActionIds.add(actionId);
      items.push({ ...a, moduleId, actionId });
      for (const id of a.checkIds || []) covered.add(id);
    }
    for (const f of findings) {
      if (!covered.has(f.id)) skipped.push({ checkId: f.id, reason: `${moduleId}: no automatic action available for this check` });
    }
  }

  return {
    id: crypto.randomUUID(),
    sessionId,
    host: sess.host,
    createdAt: new Date().toISOString(),
    items,
    skipped,
  };
}

/**
 * applyPlan(sessionId, plan, {only}) -> FixReport
 * `only` = array of actionIds to apply; null/undefined applies every item.
 */
export async function applyPlan(sessionId, plan, { only = null } = {}) {
  const stack = await stackFor(sessionId);

  let items = (plan && plan.items) || [];
  if (Array.isArray(only) && only.length) {
    const wanted = new Set(only);
    items = items.filter((i) => wanted.has(i.actionId));
  }

  const byModule = new Map();
  for (const item of items) {
    if (!byModule.has(item.moduleId)) byModule.set(item.moduleId, []);
    byModule.get(item.moduleId).push(item);
  }

  const results = [];
  const backups = [];
  const errors = [];

  for (const [moduleId, actions] of byModule) {
    const mod = fixModules[moduleId];
    if (!mod || typeof mod.apply !== 'function') {
      errors.push({ moduleId, actionId: null, error: `No fix module registered for '${moduleId}'` });
      continue;
    }
    let moduleResults = [];
    try {
      moduleResults = (await mod.apply({ session: makeFacade(sessionId), actions, stack })) || [];
    } catch (err) {
      const msg = String((err && err.message) || err);
      errors.push({ moduleId, actionId: null, error: `${moduleId}.apply failed: ${msg}` });
      for (const a of actions) {
        results.push({ moduleId, actionId: a.actionId, ok: false, output: `apply aborted: ${msg}`, backupPath: null });
      }
      continue;
    }
    for (const r of moduleResults) {
      if (!r) continue;
      results.push({ moduleId, ...r });
      const action = actions.find((a) => a.actionId === r.actionId);
      const file = action ? action.file || (action.preview && action.preview.file) || null : null;
      if (r.backupPath) backups.push({ actionId: r.actionId, moduleId, file, backupPath: r.backupPath });
      if (!r.ok) errors.push({ moduleId, actionId: r.actionId, error: String(r.output || 'failed').slice(0, 500) });
    }
  }

  return {
    planId: (plan && plan.id) || null,
    appliedAt: new Date().toISOString(),
    results,
    backups,
    errors,
  };
}

function sudoPrefix(stack) {
  return stack && stack.sudo ? 'sudo -n ' : '';
}

async function runMaybeSudo(sessionId, cmd, stack) {
  let r = await exec(sessionId, cmd, { timeoutMs: 30000 });
  if (r.code !== 0 && stack && stack.sudo) {
    r = await exec(sessionId, `sudo -n ${cmd}`, { timeoutMs: 30000 });
  }
  return r;
}

async function webserverTestAndReload(sessionId, stack) {
  const sudo = sudoPrefix(stack);
  const web = stack && stack.webserver;
  let test = { code: 0, stdout: '', stderr: '' };
  if (web === 'nginx') {
    test = await exec(sessionId, `${sudo}nginx -t 2>&1`, { timeoutMs: 30000 });
  } else if (web === 'apache') {
    test = await exec(sessionId, `${sudo}apachectl configtest 2>&1 || ${sudo}apache2ctl configtest 2>&1 || ${sudo}httpd -t 2>&1`, { timeoutMs: 30000 });
  } else {
    return { ok: true, output: `no config test for webserver '${web || 'unknown'}'` };
  }
  const testOut = (test.stdout + '\n' + test.stderr).trim();
  if (test.code !== 0 && !/Syntax OK/i.test(testOut)) {
    return { ok: false, output: `config test failed after rollback — NOT reloaded: ${testOut}`.slice(0, 1000) };
  }
  const services = web === 'apache' ? ['apache2', 'httpd'] : ['nginx'];
  for (const svc of services) {
    let r = await exec(sessionId, `${sudo}systemctl reload ${svc} 2>&1`, { timeoutMs: 30000 });
    if (r.code === 0) return { ok: true, output: `config test passed; reloaded ${svc}` };
    r = await exec(sessionId, `${sudo}service ${svc} reload 2>&1`, { timeoutMs: 30000 });
    if (r.code === 0) return { ok: true, output: `config test passed; reloaded ${svc}` };
  }
  return { ok: false, output: 'config test passed but reload failed — reload the webserver manually' };
}

/**
 * rollback(sessionId, fixReport) — restore every backup (cp -a backup original),
 * then re-run the webserver config test + reload when server config was touched.
 * -> [{file, backupPath, ok, output}] (plus a final "(webserver)" entry when relevant)
 */
export async function rollback(sessionId, fixReport) {
  const stack = await stackFor(sessionId).catch(() => null);
  const results = [];
  let touchedServerConf = false;

  for (const b of (fixReport && fixReport.backups) || []) {
    if (!b || !b.backupPath || !b.file) {
      results.push({ file: (b && b.file) || null, backupPath: (b && b.backupPath) || null, ok: false, output: 'missing file/backupPath — cannot restore' });
      continue;
    }
    try {
      const r = await runMaybeSudo(sessionId, `cp -a ${shq(b.backupPath)} ${shq(b.file)}`, stack);
      const ok = r.code === 0;
      results.push({ file: b.file, backupPath: b.backupPath, ok, output: ok ? 'restored' : (r.stderr || r.stdout || `exit ${r.code}`).slice(0, 500) });
      if (ok && (/^\/etc\/(nginx|apache2|httpd)\//.test(b.file) || /\/\.htaccess$/.test(b.file))) touchedServerConf = true;
    } catch (err) {
      results.push({ file: b.file, backupPath: b.backupPath, ok: false, output: String((err && err.message) || err) });
    }
  }

  if (touchedServerConf && stack) {
    try {
      const r = await webserverTestAndReload(sessionId, stack);
      results.push({ file: '(webserver)', backupPath: null, ok: r.ok, output: r.output });
    } catch (err) {
      results.push({ file: '(webserver)', backupPath: null, ok: false, output: String((err && err.message) || err) });
    }
  }

  return results;
}
