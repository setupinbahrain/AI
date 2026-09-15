import { all, audit, getDb, one, run } from '../db.js';
import { ACTIONS, GLOBAL_MODES, ROLE_PERMISSIONS } from '../constants.js';
import { newId, nowIso, parseJson } from '../util.js';

const DEFAULT_STATE = {
  id: 'global',
  global_mode: 'DRAFT_ONLY',
  outreach_mode: 'PAUSED',
  profile_mode: 'PAUSED',
  owned_publish_mode: 'PAUSED',
  spend_mode: 'PAUSED',
  research_mode: 'READ_ONLY',
  incident_lockdown: 0,
};

export function ensureOperatingState() {
  if (!one('SELECT id FROM operating_state WHERE id = ?', ['global'])) {
    run(
      `INSERT INTO operating_state (id, global_mode, outreach_mode, profile_mode, owned_publish_mode, spend_mode, research_mode, incident_lockdown, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [DEFAULT_STATE.id, DEFAULT_STATE.global_mode, DEFAULT_STATE.outreach_mode, DEFAULT_STATE.profile_mode, DEFAULT_STATE.owned_publish_mode, DEFAULT_STATE.spend_mode, DEFAULT_STATE.research_mode, nowIso()],
    );
  }
  const controls = ['outreach', 'profile', 'owned_publish', 'spend', 'research'];
  for (const control of controls) {
    if (!one('SELECT id FROM kill_switches WHERE scope = ? AND control = ?', ['global', control])) {
      run(
        `INSERT INTO kill_switches (id, scope, scope_id, control, engaged) VALUES (?, 'global', NULL, ?, ?)`,
        [newId('ks'), control, control === 'research' ? 0 : 1],
      );
    }
  }
}

export function getOperatingState() {
  ensureOperatingState();
  return one('SELECT * FROM operating_state WHERE id = ?', ['global']);
}

export function setGlobalMode(mode, actor = 'owner') {
  if (!GLOBAL_MODES.includes(mode)) throw new Error(`Unknown mode ${mode}`);
  ensureOperatingState();
  run(
    `UPDATE operating_state SET global_mode = ?, incident_lockdown = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
    [mode, mode === 'INCIDENT_LOCKDOWN' ? 1 : 0, nowIso(), actor, 'global'],
  );
  if (mode === 'INCIDENT_LOCKDOWN' || mode === 'PAUSED') {
    engageKillSwitch({ scope: 'global', control: 'outreach', engaged: true, reason: mode, actor });
    engageKillSwitch({ scope: 'global', control: 'profile', engaged: true, reason: mode, actor });
    engageKillSwitch({ scope: 'global', control: 'owned_publish', engaged: true, reason: mode, actor });
    engageKillSwitch({ scope: 'global', control: 'spend', engaged: true, reason: mode, actor });
  }
  audit({ actor, role: 'OWNER', action: 'SET_GLOBAL_MODE', details: { mode } });
  return getOperatingState();
}

export function listKillSwitches() {
  ensureOperatingState();
  return all('SELECT * FROM kill_switches');
}

export function engageKillSwitch({ scope = 'global', scopeId = null, control, engaged, reason = '', actor = 'owner' }) {
  const existing = one(
    'SELECT * FROM kill_switches WHERE scope = ? AND control = ? AND coalesce(scope_id, \'-\') = coalesce(?, \'-\')',
    [scope, control, scopeId],
  );
  if (existing) {
    run(
      `UPDATE kill_switches SET engaged = ?, reason = ?, engaged_at = ?, engaged_by = ? WHERE id = ?`,
      [engaged ? 1 : 0, reason, engaged ? nowIso() : null, actor, existing.id],
    );
  } else {
    run(
      `INSERT INTO kill_switches (id, scope, scope_id, control, engaged, reason, engaged_at, engaged_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [newId('ks'), scope, scopeId, control, engaged ? 1 : 0, reason, engaged ? nowIso() : null, actor],
    );
  }
  if (engaged) {
    const kinds = {
      outreach: ['SEND_OUTREACH'],
      profile: ['SUBMIT_PROFILE'],
      owned_publish: ['PUBLISH_OWNED', 'UPDATE_OWNED', 'UNPUBLISH_OWNED'],
    }[control] || [];
    if (kinds.length) {
      const placeholders = kinds.map(() => '?').join(', ');
      run(
        `UPDATE jobs SET status = 'CANCELLED', updated_at = ?, outcome_json = ? WHERE status IN ('QUEUED', 'LEASED') AND kind IN (${placeholders})`,
        [nowIso(), JSON.stringify({ cancelled: true, reason: `kill_switch:${control}` }), ...kinds],
      );
    }
  }
  audit({ actor, action: engaged ? 'KILL_SWITCH_ON' : 'KILL_SWITCH_OFF', details: { scope, scopeId, control, reason } });
  return listKillSwitches();
}

export function setChannelMode(channel, mode, actor = 'owner') {
  const columns = {
    outreach: 'outreach_mode',
    profile: 'profile_mode',
    owned_publish: 'owned_publish_mode',
    spend: 'spend_mode',
    research: 'research_mode',
  };
  if (!columns[channel]) throw new Error(`Unknown channel ${channel}`);
  ensureOperatingState();
  run(
    `UPDATE operating_state SET ${columns[channel]} = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
    [mode, nowIso(), actor, 'global'],
  );
  if (mode === 'PAUSED') {
    engageKillSwitch({ control: channel, engaged: true, reason: `channel:${mode}`, actor });
  } else if (mode === 'ENABLED' || mode === 'ON' || mode === 'APPROVED') {
    engageKillSwitch({ control: channel, engaged: false, reason: `channel:${mode}`, actor });
  }
  audit({ actor, action: 'SET_CHANNEL_MODE', details: { channel, mode } });
  return getOperatingState();
}

export function pauseAllOutgoing(actor = 'owner') {
  setChannelMode('outreach', 'PAUSED', actor);
  setChannelMode('profile', 'PAUSED', actor);
  return {
    ok: true,
    outreach: 'PAUSED',
    profile: 'PAUSED',
    owned_publish: getOperatingState().owned_publish_mode,
    queuedOutreachCancelled: true,
    note: 'Outreach and profile writes paused. Owned publishing is independent and stays in its current mode.',
  };
}

function switchEngaged(control, { projectId, campaignId, senderAccount } = {}) {
  const rows = all('SELECT * FROM kill_switches WHERE control = ? AND engaged = 1', [control]);
  return rows.some((row) => {
    if (row.scope === 'global') return true;
    if (row.scope === 'project' && row.scope_id === projectId) return true;
    if (row.scope === 'campaign' && row.scope_id === campaignId) return true;
    if (row.scope === 'sender' && row.scope_id === senderAccount) return true;
    return false;
  });
}

export function roleCan(role, action) {
  return (ROLE_PERMISSIONS[role] || []).includes(action);
}

export function createAuthorization(input, actor = 'owner') {
  const id = newId('authz');
  run(
    `INSERT INTO authorizations (
      id, project_id, campaign_id, authorized_by, authorized_at, expires_at,
      permitted_strategies_json, approved_assets_json, approved_claims_json, sender_account,
      recipient_eligibility_json, target_countries_json, target_languages_json,
      permitted_platforms_json, permitted_actions_json, max_follow_ups, sending_limits_json,
      api_model_budget_usd, spending_limit_usd, escalation_json, revoked, policy_version, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      id,
      input.projectId,
      input.campaignId || null,
      actor,
      nowIso(),
      input.expiresAt || null,
      JSON.stringify(input.permittedStrategies || []),
      JSON.stringify(input.approvedAssets || []),
      JSON.stringify(input.approvedClaims || []),
      input.senderAccount || null,
      JSON.stringify(input.recipientEligibility || {}),
      JSON.stringify(input.targetCountries || []),
      JSON.stringify(input.targetLanguages || ['en']),
      JSON.stringify(input.permittedPlatforms || []),
      JSON.stringify(input.permittedActions || ['draft']),
      input.maxFollowUps ?? 2,
      JSON.stringify(input.sendingLimits || { perDay: 0 }),
      input.apiModelBudgetUsd ?? 0,
      input.spendingLimitUsd ?? 0,
      JSON.stringify(input.escalation || {}),
      input.policyVersion || 'authority-policy-v1',
      input.notes || '',
    ],
  );
  audit({ actor, action: 'CREATE_AUTHORIZATION', projectId: input.projectId, entityType: 'authorization', entityId: id });
  return getAuthorization(id);
}

export function getAuthorization(id) {
  return one('SELECT * FROM authorizations WHERE id = ?', [id]);
}

export function revokeAuthorization(id, actor = 'owner') {
  run('UPDATE authorizations SET revoked = 1, revoked_at = ?, revoked_by = ? WHERE id = ?', [nowIso(), actor, id]);
  run(
    `UPDATE jobs SET status = 'CANCELLED', updated_at = ?, outcome_json = ? WHERE authorization_id = ? AND status IN ('QUEUED', 'LEASED')`,
    [nowIso(), JSON.stringify({ cancelled: true, reason: 'authorization_revoked' }), id],
  );
  audit({ actor, action: 'REVOKE_AUTHORIZATION', entityType: 'authorization', entityId: id });
  return getAuthorization(id);
}

function expired(authz) {
  return Boolean(authz.expires_at && Date.parse(authz.expires_at) < Date.now());
}

export function assertExternalAction({
  role = 'OWNER',
  action,
  projectId,
  campaignId,
  authorizationId,
  senderAccount,
  strategy,
  spendUsd = 0,
}) {
  if (!ACTIONS.includes(action)) {
    return { allowed: false, reason: 'UNKNOWN_ACTION' };
  }
  if (!roleCan(role, action)) {
    return { allowed: false, reason: 'ROLE_DENIED' };
  }
  const state = getOperatingState();
  if (state.incident_lockdown || state.global_mode === 'INCIDENT_LOCKDOWN') {
    return { allowed: false, reason: 'INCIDENT_LOCKDOWN' };
  }
  if (state.global_mode === 'PAUSED' && action !== 'read') {
    return { allowed: false, reason: 'GLOBAL_PAUSED' };
  }
  if (state.global_mode === 'READ_ONLY' && action !== 'read') {
    return { allowed: false, reason: 'READ_ONLY' };
  }

  const needsSend = action === 'send';
  const needsSubmit = action === 'submit';
  const needsPublish = action === 'publish';
  const needsSpend = action === 'spend' || spendUsd > 0;

  if (needsSend && (state.global_mode === 'DRAFT_ONLY' || state.outreach_mode === 'PAUSED' || switchEngaged('outreach', { projectId, campaignId, senderAccount }))) {
    return { allowed: false, reason: 'MISSING_SENDING_PERMISSION', effect: 'draft-only' };
  }
  if (needsSubmit && (state.profile_mode === 'PAUSED' || switchEngaged('profile', { projectId, campaignId }))) {
    return { allowed: false, reason: 'MISSING_SUBMIT_PERMISSION' };
  }
  if (needsPublish && (state.owned_publish_mode === 'PAUSED' || switchEngaged('owned_publish', { projectId }))) {
    return { allowed: false, reason: 'MISSING_PUBLISHING_PERMISSION' };
  }
  if (needsSpend && (state.spend_mode === 'PAUSED' || switchEngaged('spend', { projectId, campaignId }) || spendUsd > 0 && true)) {
    if (state.spend_mode === 'PAUSED' || switchEngaged('spend', { projectId, campaignId })) {
      return { allowed: false, reason: 'MISSING_SPENDING_PERMISSION', effect: 'zero-spend' };
    }
  }

  if (['send', 'submit', 'publish', 'spend'].includes(action)) {
    if (!authorizationId) return { allowed: false, reason: 'AUTHORIZATION_REQUIRED' };
    const authz = getAuthorization(authorizationId);
    if (!authz || authz.revoked) return { allowed: false, reason: 'AUTHORIZATION_REVOKED' };
    if (expired(authz)) return { allowed: false, reason: 'AUTHORIZATION_EXPIRED' };
    if (authz.project_id !== projectId) return { allowed: false, reason: 'PROJECT_MISMATCH' };
    const permittedActions = parseJson(authz.permitted_actions_json, []);
    if (!permittedActions.includes(action)) return { allowed: false, reason: 'ACTION_NOT_IN_POLICY' };
    if (strategy) {
      const strategies = parseJson(authz.permitted_strategies_json, []);
      if (strategies.length && !strategies.includes(strategy)) return { allowed: false, reason: 'STRATEGY_NOT_IN_POLICY' };
    }
    if (needsSpend && Number(authz.spending_limit_usd) <= 0) {
      return { allowed: false, reason: 'MISSING_SPENDING_PERMISSION', effect: 'zero-spend' };
    }
    if (needsSend && Number(parseJson(authz.sending_limits_json, {}).perDay || 0) <= 0 && !permittedActions.includes('send')) {
      return { allowed: false, reason: 'MISSING_SENDING_PERMISSION', effect: 'draft-only' };
    }
  }

  if (action === 'draft' && (state.global_mode === 'READ_ONLY' || state.global_mode === 'PAUSED')) {
    return { allowed: false, reason: state.global_mode };
  }

  return { allowed: true, authorizationVersion: authorizationId || 'none' };
}

export function reserveBudget({ projectId, category, amountUsd, limitUsd }) {
  const used = one(
    `SELECT COALESCE(SUM(amount_usd), 0) AS used FROM cost_ledger WHERE coalesce(project_id, '-') = coalesce(?, '-') AND category = ?`,
    [projectId, category],
  );
  if (Number(used.used) + amountUsd > limitUsd) {
    return { reserved: false, reason: 'BUDGET_EXHAUSTED' };
  }
  const id = newId('cost');
  run(
    'INSERT INTO cost_ledger (id, project_id, category, amount_usd, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, projectId, category, amountUsd, 'reserve', nowIso()],
  );
  return { reserved: true, id };
}

export function researchMayNotInheritWrites() {
  return true;
}

export { getDb };
