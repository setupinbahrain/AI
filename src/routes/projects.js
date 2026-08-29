// src/routes/projects.js — project memory REST surface.
// Projects are auto-created by audits; these routes expose them for the UI:
// listing with score trends, editing name/business/settings/notes, and the
// per-check overrides that teach the auditor what to skip on this site.

import { Router } from 'express';
import * as projects from '../store/projects.js';

const router = Router();

// GET /api/projects — summaries with score trend
router.get('/projects', (req, res) => {
  res.json(projects.listProjects());
});

// GET /api/projects/:id — full project (credentials are never stored, so never returned)
router.get('/projects/:id', (req, res) => {
  const p = projects.getProject(req.params.id);
  if (!p) return res.status(404).json({ error: 'Project not found' });
  res.json(p);
});

// PUT /api/projects/:id — update name/business/settings/server coords; append notes
router.put('/projects/:id', (req, res) => {
  const p = projects.updateProject(req.params.id, req.body || {});
  if (!p) return res.status(404).json({ error: 'Project not found' });
  res.json(p);
});

// POST /api/projects/:id/overrides {checkId, status:'not_applicable'|'accepted_risk', note}
router.post('/projects/:id/overrides', (req, res) => {
  const { checkId, status, note } = req.body || {};
  if (!note || !String(note).trim()) {
    return res.status(400).json({ error: 'A note explaining the override is required — the project memory keeps it.' });
  }
  const p = projects.setCheckOverride(req.params.id, checkId, { status, note: String(note).trim() });
  if (!p) return res.status(400).json({ error: 'Invalid project, checkId (1–752) or status (not_applicable | accepted_risk)' });
  res.json(p);
});

// DELETE /api/projects/:id/overrides/:checkId
router.delete('/projects/:id/overrides/:checkId', (req, res) => {
  const p = projects.clearCheckOverride(req.params.id, req.params.checkId);
  if (!p) return res.status(404).json({ error: 'Project not found' });
  res.json(p);
});

export default router;
