import { all, audit, one, run } from '../db.js';
import { newId, nowIso, parseJson } from '../util.js';
import { assertExternalAction } from '../security/authorization.js';
import { enqueueJob } from '../jobs/queue.js';
import { classifyVerification, parseLinks } from '../verification/link-verifier.js';
import { fetchSafe } from '../security/ssrf.js';
import { getAdapter } from './adapters/index.js';
import { assertPolicyAllows } from './policy.js';
import { hardChecks, editorialChecks } from './quality.js';
import { decidePublishAction, nativeAdaptation } from './decisions.js';
import { recordVersion } from './adapters/owned-noticeboard.js';

const destinationLocks = new Map();

function idempotencyKey({ projectId, destinationAccount, assetId, adaptation, version, action }) {
  return [projectId, destinationAccount, assetId, adaptation, version, action].join(':');
}

export function getPublication(id) {
  return one('SELECT * FROM publications WHERE id = ?', [id]);
}

export function listPublications({ projectId, status } = {}) {
  let sql = 'SELECT * FROM publications WHERE 1=1';
  const params = [];
  if (projectId) {
    sql += ' AND project_id = ?';
    params.push(projectId);
  }
  if (status) {
    sql += ' AND status = ?';
    params.push(status);
  }
  sql += ' ORDER BY updated_at DESC';
  return all(sql, params);
}

function insertPublication(row) {
  run(
    `INSERT INTO publications (
      id, project_id, policy_id, authorization_id, adapter, destination_account, asset_id, slug, adaptation,
      content_version, relationship_class, test_label, status, provider_id, public_url, title, body_html,
      canonical_link, decision, owner, next_review_at, idempotency_key, error, publisher_owner, account_owner,
      content_author, editorial_approver, publication_controller, compensation, relationship_to_setup,
      link_observed, link_qualification, indexing_status, submitted_html, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id, row.project_id, row.policy_id, row.authorization_id, row.adapter, row.destination_account, row.asset_id,
      row.slug, row.adaptation, row.content_version, row.relationship_class, row.test_label, row.status, row.provider_id,
      row.public_url, row.title, row.body_html, row.canonical_link, row.decision, row.owner, row.next_review_at,
      row.idempotency_key, row.error, row.publisher_owner, row.account_owner, row.content_author, row.editorial_approver,
      row.publication_controller, row.compensation, row.relationship_to_setup, row.link_observed, row.link_qualification,
      row.indexing_status || 'UNKNOWN', row.submitted_html, nowIso(), nowIso(),
    ],
  );
  return getPublication(row.id);
}

function patchPublication(id, fields) {
  const current = getPublication(id);
  const next = { ...current, ...fields, updated_at: nowIso() };
  run(
    `UPDATE publications SET status=?, provider_id=?, public_url=?, title=?, body_html=?, submitted_html=?,
     error=?, link_observed=?, link_qualification=?, indexing_status=?, next_review_at=?, updated_at=? WHERE id=?`,
    [
      next.status, next.provider_id ?? null, next.public_url ?? null, next.title, next.body_html, next.submitted_html ?? next.body_html,
      next.error ?? null, next.link_observed ?? null, next.link_qualification ?? null, next.indexing_status || 'UNKNOWN',
      next.next_review_at ?? null, next.updated_at, id,
    ],
  );
  return getPublication(id);
}

async function verifyPublicationRecord(pub, { allowLoopback = true } = {}) {
  let body = pub.body_html || '';
  let status = 200;
  let url = pub.public_url;
  if (pub.public_url && /^https?:\/\/127\.0\.0\.1/.test(pub.public_url)) {
    try {
      const fetched = await fetchSafe(pub.public_url, { allowLoopback, allowlistHosts: ['127.0.0.1', 'localhost'] });
      body = fetched.body;
      status = fetched.status;
      url = fetched.url;
    } catch {
      return patchPublication(pub.id, { status: 'RESULT_UNKNOWN', error: 'verify_fetch_failed' });
    }
  }
  const parseBase = url && /^https?:\/\//i.test(url) ? url : 'https://noticeboard.local/';
  const classified = classifyVerification({
    response: { status, body, url: parseBase },
    targetUrl: pub.canonical_link,
  });
  const links = parseLinks(body, parseBase);
  const disclosure = /TEST owned notice|Owned notice published by Setup/i.test(body);
  let nextStatus = 'PUBLISHED_UNVERIFIED';
  if (classified.lifecycle === 'VERIFIED_LIVE' && disclosure) nextStatus = 'VERIFIED_LIVE';
  else if (classified.lifecycle === 'UNKNOWN') nextStatus = 'RESULT_UNKNOWN';
  else if (!disclosure) nextStatus = 'CORRECTION_REQUIRED';
  const updated = patchPublication(pub.id, {
    status: nextStatus,
    link_observed: classified.flags.LINK_OBSERVED ? 1 : 0,
    link_qualification: pub.test_label === 'TEST' ? 'owned_test_not_earned' : (classified.flags.RELATIONSHIP_CLASS || 'owned_network'),
    indexing_status: 'UNKNOWN',
    error: nextStatus === 'VERIFIED_LIVE' ? null : classified.note,
  });
  return { publication: updated, classified, links, disclosure };
}

export async function executePublication(input) {
  const {
    projectId,
    policyId,
    authorizationId,
    adapter: adapterName = 'owned_noticeboard',
    destinationAccount,
    asset,
    action = 'publish',
    role = 'OWNER',
    actor = 'owner',
    simulateTimeout = false,
    newsletterDelivery = false,
    expectedHtml = null,
    slug: requestedSlug,
    test = true,
  } = input;

  const adapter = getAdapter(adapterName);
  if (!adapter) {
    return { ok: false, blockerKind: 'adapter_not_implemented', reason: 'ADAPTER_NOT_IMPLEMENTED', adapter: adapterName };
  }

  const permission = assertExternalAction({
    role,
    action: action === 'createDraft' ? 'draft' : 'publish',
    projectId,
    authorizationId,
  });
  const policy = assertPolicyAllows({
    policyId,
    action,
    adapter: adapterName,
    destinationAccount,
    category: 'noticeboard_short',
    newsletterDelivery,
  });
  if (!policy.allowed) {
    return { ok: false, blockerKind: 'owner_authorization', reason: policy.reason, permission, policy };
  }
  if (!permission.allowed) {
    return { ok: false, blockerKind: permission.reason === 'MISSING_PUBLISHING_PERMISSION' ? 'owner_authorization' : 'owner_authorization', reason: permission.reason, permission };
  }

  const account = await adapter.checkAccount();
  if (account.status && account.status !== 'ok') {
    return { ok: false, blockerKind: 'account_access', reason: account.reason || account.status, account };
  }
  const perms = await adapter.checkPermissions({ destinationAccount, projectId });
  if (perms.status !== 'ok') {
    return { ok: false, blockerKind: 'owner_authorization', reason: perms.reason || perms.status };
  }

  const existing = one(
    'SELECT * FROM publications WHERE project_id = ? AND destination_account = ? AND asset_id = ? AND adaptation = ? ORDER BY created_at DESC',
    [projectId, destinationAccount, asset.id, 'noticeboard_short'],
  );
  const decision = decidePublishAction({
    destinationKind: adapterName === 'owned_noticeboard' ? 'noticeboard' : adapterName,
    existingPublication: existing && ['VERIFIED_LIVE', 'PUBLISHED_UNVERIFIED', 'DRAFT'].includes(existing.status) ? existing : null,
    factsChanged: action === 'updatePublication',
    unansweredNeed: true,
    informationCurrent: true,
    strongExistingPage: adapterName !== 'owned_noticeboard',
  });
  if (action === 'publish' && decision.decision === 'DO_NOTHING' && existing?.status === 'VERIFIED_LIVE') {
    return { ok: true, skipped: true, decision, publication: existing };
  }

  const brand = projectId === 'proj_oman' ? 'Setup in Oman' : 'Setup in Bahrain';
  const native = nativeAdaptation({ destinationKind: 'noticeboard', asset, brand, test });
  const slug = requestedSlug || `${asset.topic_cluster || 'notice'}-notice`.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  const payload = {
    projectId,
    slug,
    title: native.title,
    body_html: native.body_html,
    canonical_link: native.canonical_link,
    relationship_class: test ? 'TEST' : 'OWNED_CONTENT',
  };
  const validated = await adapter.validatePayload(payload);
  if (validated.status !== 'ok') return { ok: false, reason: 'INVALID_PAYLOAD', validated };

  const editorial = editorialChecks({ bodyText: native.body_html.replace(/<[^>]+>/g, ' '), audienceRelevant: true, factsSupported: true });
  const hard = hardChecks({
    permission,
    projectId,
    expectedProjectId: projectId,
    destination: destinationAccount,
    payload,
    secretsText: `${native.title}\n${native.body_html}`,
    duplicate: false,
  });
  if (!hard.ok) return { ok: false, reason: 'HARD_CHECK_FAILED', hard };
  if (!editorial.ok) return { ok: false, reason: 'EDITORIAL_HOLD', editorial, holdItem: true };

  const version = String(asset.content_version || '1');
  const key = idempotencyKey({
    projectId,
    destinationAccount,
    assetId: asset.id,
    adaptation: native.adaptation,
    version,
    action,
  });
  const replay = one('SELECT * FROM publications WHERE idempotency_key = ?', [key]);
  if (replay && action !== 'updatePublication') {
    return { ok: true, duplicate: true, publication: replay };
  }
  if (action === 'publish' && existing?.status === 'DRAFT') {
    existing.idempotency_key = key;
  }

  const job = enqueueJob({
    projectId,
    kind: action === 'updatePublication' ? 'UPDATE_OWNED' : action === 'unpublishOrDeleteWherePermitted' ? 'UNPUBLISH_OWNED' : 'PUBLISH_OWNED',
    idempotencyKey: `job:${key}`,
    authorizationId,
    payload: { publicationAction: action, slug, adapter: adapterName },
  });

  if (destinationLocks.has(destinationAccount)) {
    return { ok: false, reason: 'DESTINATION_BUSY', job };
  }
  destinationLocks.set(destinationAccount, true);
  try {
    let pub = replay
      || (action === 'publish' && existing?.status === 'DRAFT' ? existing : null)
      || (['updatePublication', 'unpublishOrDeleteWherePermitted'].includes(action) ? existing : null);
    if (!pub) {
      pub = insertPublication({
        id: newId('pub'),
        project_id: projectId,
        policy_id: policyId,
        authorization_id: authorizationId,
        adapter: adapterName,
        destination_account: destinationAccount,
        asset_id: asset.id,
        slug,
        adaptation: native.adaptation,
        content_version: version,
        relationship_class: test ? 'TEST' : 'OWNED_CONTENT',
        test_label: test ? 'TEST' : null,
        status: 'QUEUED',
        provider_id: null,
        public_url: null,
        title: native.title,
        body_html: native.body_html,
        canonical_link: native.canonical_link,
        decision: decision.decision,
        owner: actor,
        next_review_at: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString(),
        idempotency_key: key,
        error: null,
        publisher_owner: actor,
        account_owner: actor,
        content_author: actor,
        editorial_approver: actor,
        publication_controller: 'owned_noticeboard_adapter',
        compensation: 'none',
        relationship_to_setup: test ? 'TEST' : 'OWNED_CONTENT',
        link_observed: 0,
        link_qualification: 'owned_test_not_earned',
        indexing_status: 'UNKNOWN',
        submitted_html: native.body_html,
      });
      recordVersion(pub.id, 'original', native.body_html);
    }

    if (action === 'createDraft') {
      const drafted = patchPublication(pub.id, { status: 'DRAFT' });
      audit({ actor, action: 'PUBLICATION_DRAFT', projectId, entityType: 'publication', entityId: pub.id, authorizationId });
      return { ok: true, publication: drafted, jobStatus: 'DONE', decision };
    }

    if (action === 'unpublishOrDeleteWherePermitted') {
      await adapter.unpublishOrDeleteWherePermitted({ projectId, slug, provider_id: pub.provider_id });
      const removed = patchPublication(pub.id, { status: 'REMOVED' });
      return { ok: true, publication: removed, jobStatus: 'DONE' };
    }

    if (action === 'updatePublication') {
      const current = await adapter.getPublication({ projectId, slug, provider_id: pub.provider_id });
      if (current.status === 'ok') recordVersion(pub.id, 'current_before_update', current.body_html);
      const updatedRemote = await adapter.updatePublication({
        ...payload,
        projectId,
        expectedHtml,
      });
      if (updatedRemote.status === 'conflict') {
        return { ok: false, reason: 'INDEPENDENT_EDITS', publication: patchPublication(pub.id, { status: 'CORRECTION_REQUIRED', error: 'current_differs' }) };
      }
      recordVersion(pub.id, 'submitted', payload.body_html);
      const patched = patchPublication(pub.id, {
        status: simulateTimeout ? 'RESULT_UNKNOWN' : 'PUBLISHED_UNVERIFIED',
        provider_id: updatedRemote.provider_id,
        public_url: updatedRemote.public_url,
        body_html: payload.body_html,
        submitted_html: payload.body_html,
      });
      if (simulateTimeout) return { ok: true, publication: patched, jobStatus: 'RESULT_UNKNOWN', reconcile: true };
      const verified = await verifyPublicationRecord(patched);
      audit({ actor, action: 'PUBLICATION_UPDATED', projectId, entityType: 'publication', entityId: pub.id, authorizationId });
      return { ok: true, ...verified, jobStatus: 'DONE', decision };
    }

    const published = await adapter.publish(payload);
    recordVersion(pub.id, 'submitted', payload.body_html);
    const patched = patchPublication(pub.id, {
      status: simulateTimeout ? 'RESULT_UNKNOWN' : 'PUBLISHED_UNVERIFIED',
      provider_id: published.provider_id,
      public_url: published.public_url,
      body_html: payload.body_html,
      submitted_html: payload.body_html,
      error: simulateTimeout ? 'timeout_after_possible_publication' : null,
    });
    if (simulateTimeout) {
      return { ok: true, publication: patched, jobStatus: 'RESULT_UNKNOWN', reconcile: true, note: 'Do not create another post until reconcile.' };
    }
    const verified = await verifyPublicationRecord(patched);
    audit({ actor, action: 'PUBLICATION_PUBLISHED', projectId, entityType: 'publication', entityId: pub.id, authorizationId });
    return { ok: true, ...verified, jobStatus: 'DONE', decision, newsletter_delivery: false };
  } finally {
    destinationLocks.delete(destinationAccount);
  }
}

export async function reconcilePublication(id) {
  const pub = getPublication(id);
  if (!pub) return { ok: false, reason: 'NOT_FOUND' };
  const adapter = getAdapter(pub.adapter);
  const remote = await adapter.getPublication({ projectId: pub.project_id, slug: pub.slug, provider_id: pub.provider_id });
  if (remote.status === 'missing') {
    return { ok: true, publication: patchPublication(id, { status: 'FAILED', error: 'not_found_on_reconcile' }) };
  }
  const patched = patchPublication(id, {
    status: 'PUBLISHED_UNVERIFIED',
    body_html: remote.body_html,
    error: null,
  });
  return verifyPublicationRecord(patched);
}

export async function executeFromJob(job, { role, actor }) {
  const payload = parseJson(job.payload_json, {});
  const pub = one('SELECT * FROM publications WHERE project_id = ? AND slug = ? ORDER BY created_at DESC', [job.project_id, payload.slug]);
  if (!pub) return { ok: false, jobStatus: 'FAILED', reason: 'PUBLICATION_ROW_MISSING' };
  if (pub.status === 'VERIFIED_LIVE') return { ok: true, jobStatus: 'DONE', publication: pub, duplicate: true };
  return { ok: true, jobStatus: 'DONE', publication: pub, note: 'Row already processed by executePublication.' };
}

export { verifyPublicationRecord, idempotencyKey };
