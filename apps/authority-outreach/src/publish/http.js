import express from 'express';
import { all } from '../db.js';
import { listAssets } from '../assets/library.js';
import { setChannelMode, getOperatingState } from '../security/authorization.js';
import { createPublishingPolicy, listPublishingPolicies, revokePublishingPolicy } from './policy.js';
import { executePublication, listPublications, getPublication, reconcilePublication } from './executor.js';
import { publishingControl } from './control.js';
import { ingestActivationMessage, listMailboxEvents } from './mailbox.js';
import { getAdapter, listAdapters } from './adapters/index.js';
import { ADAPTER_METHODS } from './capabilities.js';
import { listMaintenance, factsChangeReview } from './maintenance.js';

const router = express.Router();

function actor(req) {
  return {
    role: req.header('x-authority-role') || 'OWNER',
    actor: req.header('x-authority-actor') || 'owner',
  };
}

router.get('/control', async (req, res) => {
  res.json(await publishingControl(req.query.projectId || null));
});

router.get('/policies', (req, res) => {
  res.json({ items: listPublishingPolicies(req.query.projectId) });
});

router.post('/policies', (req, res) => {
  res.status(201).json(createPublishingPolicy(req.body, actor(req).actor));
});

router.post('/policies/:id/revoke', (req, res) => {
  res.json(revokePublishingPolicy(req.params.id, actor(req).actor));
});

router.post('/channel', (req, res) => {
  res.json(setChannelMode(req.body.channel, req.body.mode, actor(req).actor));
});

router.get('/publications', (req, res) => {
  res.json({ items: listPublications({ projectId: req.query.projectId, status: req.query.status }) });
});

router.get('/publications/:id', (req, res) => {
  const row = getPublication(req.params.id);
  if (!row) return res.status(404).json({ error: 'NOT_FOUND' });
  res.json(row);
});

router.post('/publications/:id/reconcile', async (req, res) => {
  res.json(await reconcilePublication(req.params.id));
});

router.post('/execute', async (req, res) => {
  const body = req.body || {};
  const assets = listAssets(body.projectId);
  const asset = assets.find((item) => item.id === body.assetId) || assets.find((item) => item.canonical_url === body.canonicalUrl) || assets[0];
  if (!asset) return res.status(400).json({ error: 'ASSET_REQUIRED' });
  const result = await executePublication({
    ...body,
    asset,
    role: actor(req).role,
    actor: actor(req).actor,
  });
  res.status(result.ok ? 200 : 409).json(result);
});

router.get('/adapters', async (_req, res) => {
  const items = [];
  for (const name of listAdapters()) {
    const adapter = getAdapter(name);
    const account = await adapter.checkAccount();
    const methods = {};
    for (const method of ADAPTER_METHODS) {
      methods[method] = typeof adapter[method] === 'function' && name === 'owned_noticeboard' ? 'IMPLEMENTED' : (method === 'checkAccount' ? 'IMPLEMENTED' : 'NOT_SUPPORTED');
    }
    items.push({ adapter: name, account, methods, evidence: adapter.evidence });
  }
  res.json({ items });
});

router.get('/maintenance', (req, res) => {
  res.json({ items: listMaintenance(req.query.projectId) });
});

router.post('/maintenance/facts-change', (req, res) => {
  res.status(201).json(factsChangeReview(req.body));
});

router.get('/mailbox', (_req, res) => res.json({ items: listMailboxEvents() }));
router.post('/mailbox/activation', (req, res) => {
  res.json(ingestActivationMessage(req.body || {}));
});

router.get('/operating', (_req, res) => res.json(getOperatingState()));
router.get('/authorizations-needed', (_req, res) => res.json({ items: all('SELECT * FROM authorizations') }));

export { router as publishRouter };
