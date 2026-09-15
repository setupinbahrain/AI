import express from 'express';
import { all, audit, one } from '../db.js';
import { commandCenter, operatorAsk } from '../operator.js';
import { listProjects, getProject } from '../projects/catalog.js';
import { listOpportunities, getOpportunity } from '../discovery/engine.js';
import { qualifyOpportunity } from '../qualification/score.js';
import { listAssets, matchAsset } from '../assets/library.js';
import { listKillSwitches, getOperatingState, pauseAllOutgoing, setGlobalMode, engageKillSwitch, createAuthorization, revokeAuthorization, assertExternalAction } from '../security/authorization.js';
import { verifySource } from '../verification/link-verifier.js';
import { dataforseoStatus, listObservations } from '../providers/dataforseo.js';
import { draftOutreach, queueOrSend, recordReply, addSuppression, isSuppressed } from '../outreach/engine.js';
import { bootstrap, discoverCompetitorGap, runVerticalWorkflow, seedDemoOpportunities } from '../workflow.js';
import { ROLE_PERMISSIONS } from '../constants.js';
import { publishRouter } from '../publish/http.js';
import { publishingControl } from '../publish/control.js';

const router = express.Router();
router.use('/publish', publishRouter);

function actor(req) {
  return {
    role: req.header('x-authority-role') || 'OWNER',
    actor: req.header('x-authority-actor') || 'owner',
    projectIds: ['proj_bahrain', 'proj_oman'],
  };
}

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Setup Authority & Outreach OS', mode: getOperatingState().global_mode, gated: false });
});

router.get('/command-center', async (req, res) => {
  const projectId = req.query.projectId || null;
  const center = commandCenter(projectId);
  center.publishing = await publishingControl(projectId);
  res.json(center);
});

router.get('/projects', (_req, res) => res.json({ projects: listProjects() }));
router.get('/projects/:id', (req, res) => {
  const project = getProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'NOT_FOUND' });
  res.json(project);
});

router.get('/opportunities', (req, res) => {
  res.json({ items: listOpportunities({ projectId: req.query.projectId, status: req.query.status, topic: req.query.topic, q: req.query.q }) });
});

router.get('/opportunities/:id', (req, res) => {
  const row = getOpportunity(req.params.id);
  if (!row) return res.status(404).json({ error: 'NOT_FOUND' });
  const asset = row.matched_asset_id ? one('SELECT * FROM assets WHERE id = ?', [row.matched_asset_id]) : null;
  const verifications = all('SELECT * FROM verifications WHERE opportunity_id = ?', [row.id]);
  const messages = all('SELECT * FROM outreach_messages WHERE opportunity_id = ?', [row.id]);
  res.json({ opportunity: row, asset, verifications, messages });
});

router.post('/opportunities/discover', (req, res) => {
  const { projectId, citations } = req.body || {};
  if (!projectId || !Array.isArray(citations)) return res.status(400).json({ error: 'projectId and citations required' });
  res.status(201).json({ created: discoverCompetitorGap({ projectId, citations }) });
});

router.post('/opportunities/:id/qualify', (req, res) => {
  const row = getOpportunity(req.params.id);
  if (!row) return res.status(404).json({ error: 'NOT_FOUND' });
  res.json(qualifyOpportunity(row, req.body || {}));
});

router.post('/opportunities/:id/match-asset', (req, res) => {
  const row = getOpportunity(req.params.id);
  if (!row) return res.status(404).json({ error: 'NOT_FOUND' });
  res.json(matchAsset(row));
});

router.post('/opportunities/:id/draft', (req, res) => {
  const permission = assertExternalAction({ ...actor(req), action: 'draft', projectId: req.body?.projectId });
  if (!permission.allowed && permission.reason !== 'MISSING_SENDING_PERMISSION') {
    if (['READ_ONLY', 'GLOBAL_PAUSED', 'INCIDENT_LOCKDOWN'].includes(permission.reason)) {
      return res.status(403).json(permission);
    }
  }
  const opportunity = getOpportunity(req.params.id);
    const asset = one('SELECT * FROM assets WHERE id = ?', [opportunity.matched_asset_id]) || listAssets(opportunity.project_id)[0];
  const draft = draftOutreach({
    opportunity,
    asset,
    playbook: req.body?.playbook || 'RESOURCE_PAGE',
    retrievedSnippet: req.body?.retrievedSnippet || '',
  });
  const sendAttempt = queueOrSend({
    ...actor(req),
    projectId: opportunity.project_id,
    campaignId: req.body?.campaignId,
    authorizationId: req.body?.authorizationId,
    opportunity,
    draft,
    toEmail: req.body?.toEmail,
    domain: req.body?.domain,
  });
  res.json({ draft, sendAttempt });
});

router.get('/assets', (req, res) => res.json({ items: listAssets(req.query.projectId) }));
router.get('/verified-links', (_req, res) => res.json({ items: all('SELECT * FROM verifications ORDER BY observed_at DESC') }));
router.get('/results', (_req, res) => res.json({
  outcomes: all('SELECT * FROM outcomes ORDER BY observed_at DESC'),
  placements: all('SELECT * FROM placements ORDER BY created_at DESC'),
  costs: all('SELECT * FROM cost_ledger'),
  join_quality: 'NOT_CONNECTED',
}));

router.get('/policies', (_req, res) => res.json({
  operating: getOperatingState(),
  killSwitches: listKillSwitches(),
  roles: ROLE_PERMISSIONS,
}));
router.post('/policies/mode', (req, res) => res.json(setGlobalMode(req.body.mode, actor(req).actor)));
router.post('/kill-switches', (req, res) => res.json(engageKillSwitch({ ...req.body, actor: actor(req).actor })));
router.post('/kill-switches/pause-outgoing', (req, res) => res.json(pauseAllOutgoing(actor(req).actor)));

router.get('/authorizations', (_req, res) => res.json({ items: all('SELECT * FROM authorizations ORDER BY authorized_at DESC') }));
router.post('/authorizations', (req, res) => res.status(201).json(createAuthorization(req.body, actor(req).actor)));
router.post('/authorizations/:id/revoke', (req, res) => res.json(revokeAuthorization(req.params.id, actor(req).actor)));

router.get('/integrations', (_req, res) => res.json({ connectors: all('SELECT * FROM connectors'), dataforseo: dataforseoStatus(), observations: listObservations() }));
router.get('/audit', (_req, res) => res.json({ items: all('SELECT * FROM audit_log ORDER BY at DESC LIMIT 200') }));
router.get('/costs', (_req, res) => res.json({ items: all('SELECT * FROM cost_ledger'), note: 'API/GPU/staff/sponsorship stay separate. Zero API spend is not a free operation.' }));

router.post('/verify', async (req, res) => {
  const result = await verifySource({
    projectId: req.body.projectId,
    opportunityId: req.body.opportunityId,
    sourceUrl: req.body.sourceUrl,
    targetUrl: req.body.targetUrl,
    allowLoopback: req.body.allowLoopback === true,
    allowlistHosts: req.body.allowlistHosts || [],
  });
  res.json(result);
});

router.post('/replies', (req, res) => res.status(201).json(recordReply(req.body)));
router.post('/suppression', (req, res) => res.status(201).json(addSuppression(req.body)));
router.get('/suppression', (_req, res) => res.json({ items: all('SELECT * FROM suppression') }));

router.post('/ask', (req, res) => res.json(operatorAsk(req.body.question || req.query.q, { projectId: req.body.projectId || req.query.projectId })));
router.get('/ask', (req, res) => res.json(operatorAsk(req.query.q, { projectId: req.query.projectId })));

router.post('/workflow/test-owned', async (req, res) => {
  const result = await runVerticalWorkflow(req.body || {});
  audit({ actor: actor(req).actor, action: 'TEST_OWNED_WORKFLOW', details: { label: result.label } });
  res.json(result);
});

router.post('/seed', (_req, res) => {
  seedDemoOpportunities();
  res.json({ ok: true });
});

export function attachApi(ui) {
  ui.use('/api', router);
  bootstrap();
  seedDemoOpportunities();
}

export { isSuppressed, bootstrap };
