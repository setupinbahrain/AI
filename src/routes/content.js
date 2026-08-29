// src/routes/content.js — checklist-compliant content creator.

import { Router } from 'express';
import { db, newId, scrubCredentials } from '../store/db.js';
import * as projects from '../store/projects.js';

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

async function buildLlm(settings) {
  // Optional — generator falls back to deterministic templates when null.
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

// POST /api/content {brief} -> generated content record
router.post('/', wrap(async (req, res) => {
  const body = req.body || {};
  const brief = body.brief && typeof body.brief === 'object' ? body.brief : body;
  const validTypes = new Set(['location', 'service', 'blog', 'faq']);
  if (!brief || typeof brief !== 'object' || !validTypes.has(brief.type)) {
    return res.status(400).json({ error: "brief.type must be one of 'location' | 'service' | 'blog' | 'faq'" });
  }

  const settings = db.getSettings();
  const llm = await buildLlm(settings);
  const { generateContent } = await importModule('../content/generator.js', 'src/content/generator.js');

  // Project memory: prefill missing brief fields from the project's remembered
  // business NAP + content details (neighborhoods, landmarks, staff, facts).
  let project = null;
  try {
    const origin = brief.projectId || brief.business?.url || null;
    if (origin) project = projects.getProject(brief.projectId) || projects.getOrCreateProject(origin);
    if (project) {
      brief.business = { ...project.business, ...(brief.business || {}) };
      const mem = project.memory?.contentBrief || {};
      for (const k of ['neighborhoods', 'landmarks', 'staff', 'uniqueFacts', 'testimonials']) {
        if ((!Array.isArray(brief[k]) || !brief[k].length) && Array.isArray(mem[k]) && mem[k].length) {
          brief[k] = mem[k];
        }
      }
    }
  } catch { project = null; }

  let generated;
  try {
    generated = await generateContent(brief, llm);
  } catch (e) {
    return res.status(400).json({ error: `Content generation failed: ${String((e && e.message) || e).slice(0, 300)}` });
  }
  if (!generated || typeof generated !== 'object') {
    return res.status(500).json({ error: 'Content generator returned nothing' });
  }

  const record = {
    id: newId('con'),
    createdAt: new Date().toISOString(),
    brief: scrubCredentials({ ...brief }),
    ...generated,
  };
  db.saveContent(record);

  // Project memory: remember this piece + merge new brief details for next time.
  try {
    if (project) {
      projects.recordContent(project, record);
      projects.rememberBrief(project, brief);
    }
  } catch { /* never break the response */ }

  res.json(record);
}));

// GET /api/content -> list
router.get('/', wrap(async (req, res) => {
  res.json(db.listContent());
}));

export default router;
