// src/routes/misc.js — registry + settings.

import { Router } from 'express';
import { db } from '../store/db.js';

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

// GET /api/registry -> {registry, engineerNames}
router.get('/registry', wrap(async (req, res) => {
  const mod = await importModule('../registry/index.js', 'src/registry/index.js');
  res.json({ registry: mod.registry || [], engineerNames: mod.ENGINEER_NAMES || {} });
}));

// ---------------------------------------------------------------------------
// settings — secrets masked on read; masked values ignored on write
// ---------------------------------------------------------------------------

const SECRET_FIELDS = ['anthropicApiKey', 'psiApiKey'];

function maskSecret(v) {
  return typeof v === 'string' && v.length > 0 ? `****${v.slice(-4)}` : '';
}

function maskSettings(settings) {
  const out = JSON.parse(JSON.stringify(settings || {}));
  for (const f of SECRET_FIELDS) out[f] = maskSecret(out[f]);
  return out;
}

// GET /api/settings
router.get('/settings', wrap(async (req, res) => {
  res.json(maskSettings(db.getSettings()));
}));

// PUT /api/settings — accepts new secret values only when they are not masked
router.put('/settings', wrap(async (req, res) => {
  const b = req.body || {};
  const current = db.getSettings();
  const next = { ...current };

  for (const f of SECRET_FIELDS) {
    if (typeof b[f] === 'string' && !b[f].startsWith('****')) next[f] = b[f].trim();
  }
  if (typeof b.model === 'string' && b.model.trim()) next.model = b.model.trim();
  if (b.llmBudget !== undefined) {
    const n = Number(b.llmBudget);
    if (Number.isFinite(n) && n >= 0) next.llmBudget = Math.floor(n);
  }
  if (b.business && typeof b.business === 'object') {
    next.business = { ...current.business };
    for (const k of ['name', 'category', 'phone', 'address', 'city', 'region', 'country', 'url']) {
      if (typeof b.business[k] === 'string') next.business[k] = b.business[k].trim();
    }
  }

  db.saveSettings(next);
  res.json(maskSettings(db.getSettings()));
}));

export default router;
