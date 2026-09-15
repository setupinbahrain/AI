import { all, audit, one, run } from '../db.js';
import { newId, nowIso, parseJson } from '../util.js';

export function createPublishingPolicy(input, actor = 'owner') {
  const id = newId('ppol');
  run(
    `INSERT INTO publishing_policies (
      id, project_id, name, destination_account, adapter, permitted_paths_json, content_categories_json,
      approved_sources_json, permitted_actions_json, budget_usd, cadence, disclosure_rules, review_conditions,
      expires_at, newsletter_delivery, revoked, authorized_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      id,
      input.projectId,
      input.name,
      input.destinationAccount,
      input.adapter,
      JSON.stringify(input.permittedPaths || ['/published/']),
      JSON.stringify(input.contentCategories || ['noticeboard_short']),
      JSON.stringify(input.approvedSources || []),
      JSON.stringify(input.permittedActions || ['createDraft', 'publish', 'updatePublication', 'unpublishOrDeleteWherePermitted']),
      input.budgetUsd ?? 0,
      input.cadence || 'on_demand',
      input.disclosureRules || 'Label TEST notices. Do not claim independent editorial endorsement.',
      input.reviewConditions || 'New regulated claims and unresolved factual conflicts go to review.',
      input.expiresAt || null,
      input.newsletterDelivery ? 1 : 0,
      actor,
      nowIso(),
    ],
  );
  audit({ actor, action: 'CREATE_PUBLISHING_POLICY', projectId: input.projectId, entityType: 'publishing_policy', entityId: id });
  return getPublishingPolicy(id);
}

export function getPublishingPolicy(id) {
  return one('SELECT * FROM publishing_policies WHERE id = ?', [id]);
}

export function listPublishingPolicies(projectId) {
  return projectId
    ? all('SELECT * FROM publishing_policies WHERE project_id = ? ORDER BY created_at DESC', [projectId])
    : all('SELECT * FROM publishing_policies ORDER BY created_at DESC');
}

export function revokePublishingPolicy(id, actor = 'owner') {
  run('UPDATE publishing_policies SET revoked = 1 WHERE id = ?', [id]);
  run(
    `UPDATE jobs SET status = 'CANCELLED', updated_at = ?, outcome_json = ? WHERE status IN ('QUEUED', 'LEASED') AND kind IN ('PUBLISH_OWNED', 'UPDATE_OWNED', 'UNPUBLISH_OWNED')`,
    [nowIso(), JSON.stringify({ cancelled: true, reason: 'publishing_policy_revoked' })],
  );
  audit({ actor, action: 'REVOKE_PUBLISHING_POLICY', entityType: 'publishing_policy', entityId: id });
  return getPublishingPolicy(id);
}

export function assertPolicyAllows({ policyId, action, adapter, destinationAccount, category, newsletterDelivery = false }) {
  if (!policyId) return { allowed: false, reason: 'POLICY_REQUIRED' };
  const policy = getPublishingPolicy(policyId);
  if (!policy) return { allowed: false, reason: 'POLICY_MISSING' };
  if (policy.revoked) return { allowed: false, reason: 'POLICY_REVOKED' };
  if (policy.expires_at && Date.parse(policy.expires_at) < Date.now()) return { allowed: false, reason: 'POLICY_EXPIRED' };
  if (adapter && policy.adapter !== adapter) return { allowed: false, reason: 'ADAPTER_NOT_IN_POLICY' };
  if (destinationAccount && policy.destination_account !== destinationAccount) return { allowed: false, reason: 'DESTINATION_NOT_IN_POLICY' };
  const actions = parseJson(policy.permitted_actions_json, []);
  if (action && !actions.includes(action)) return { allowed: false, reason: 'ACTION_NOT_IN_POLICY' };
  const categories = parseJson(policy.content_categories_json, []);
  if (category && categories.length && !categories.includes(category)) return { allowed: false, reason: 'CATEGORY_NOT_IN_POLICY' };
  if (newsletterDelivery && !policy.newsletter_delivery) {
    return { allowed: false, reason: 'NEWSLETTER_DELIVERY_NOT_AUTHORIZED', note: 'Content publication does not imply email delivery.' };
  }
  return { allowed: true, policy };
}

export function seedDefaultPolicies() {
  if (one('SELECT id FROM publishing_policies WHERE name = ?', ['owned-noticeboard-bahrain'])) return;
  const expires = new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString();
  createPublishingPolicy({
    projectId: 'proj_bahrain',
    name: 'owned-noticeboard-bahrain',
    destinationAccount: 'noticeboard:proj_bahrain',
    adapter: 'owned_noticeboard',
    permittedPaths: ['/published/proj_bahrain/'],
    contentCategories: ['noticeboard_short'],
    approvedSources: ['https://setupinbahrain.com/'],
    permittedActions: ['createDraft', 'publish', 'getPublication', 'updatePublication', 'unpublishOrDeleteWherePermitted'],
    budgetUsd: 0,
    cadence: 'on_demand',
    expiresAt: expires,
    newsletterDelivery: false,
  }, 'system-seed');
  createPublishingPolicy({
    projectId: 'proj_oman',
    name: 'owned-noticeboard-oman',
    destinationAccount: 'noticeboard:proj_oman',
    adapter: 'owned_noticeboard',
    permittedPaths: ['/published/proj_oman/'],
    contentCategories: ['noticeboard_short'],
    approvedSources: [
      'https://setupinoman.com/how-to-register-a-company-in-oman-online/',
      'https://setupinoman.com/corporate-bank-account-in-oman/',
      'https://setupinoman.com/investor-visa-in-oman/',
    ],
    permittedActions: ['createDraft', 'publish', 'getPublication', 'updatePublication', 'unpublishOrDeleteWherePermitted'],
    budgetUsd: 0,
    cadence: 'on_demand',
    expiresAt: expires,
    newsletterDelivery: false,
  }, 'system-seed');
}
