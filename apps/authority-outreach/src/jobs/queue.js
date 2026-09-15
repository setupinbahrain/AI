import { one, run } from '../db.js';
import { newId, nowIso } from '../util.js';
import { assertExternalAction } from '../security/authorization.js';

const inFlight = new Map();

export function enqueueJob({ projectId, campaignId = null, kind, idempotencyKey, authorizationId = null, payload = {} }) {
  const existing = one('SELECT * FROM jobs WHERE idempotency_key = ?', [idempotencyKey]);
  if (existing) return existing;
  const id = newId('job');
  run(
    `INSERT INTO jobs (id, campaign_id, project_id, kind, idempotency_key, authorization_id, authorization_version, attempt_count, status, payload_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'QUEUED', ?, ?, ?)`,
    [id, campaignId, projectId, kind, idempotencyKey, authorizationId, authorizationId, JSON.stringify(payload), nowIso(), nowIso()],
  );
  return one('SELECT * FROM jobs WHERE id = ?', [id]);
}

export async function dispatchJob(job, { role = 'OWNER', actor = 'system' } = {}) {
  if (inFlight.has(job.idempotency_key)) {
    return { status: 'LOCKED', reason: 'duplicate_in_flight' };
  }
  const action = job.kind === 'SEND_OUTREACH' ? 'send' : job.kind === 'SUBMIT_PROFILE' ? 'submit' : ['PUBLISH_OWNED', 'UPDATE_OWNED', 'UNPUBLISH_OWNED'].includes(job.kind) ? 'publish' : 'read';
  if (['send', 'submit', 'publish'].includes(action)) {
    const permission = assertExternalAction({
      role,
      action,
      projectId: job.project_id,
      campaignId: job.campaign_id,
      authorizationId: job.authorization_id,
    });
    if (!permission.allowed) {
      run('UPDATE jobs SET status = ?, outcome_json = ?, updated_at = ? WHERE id = ?', [
        'BLOCKED', JSON.stringify(permission), nowIso(), job.id,
      ]);
      return { status: 'BLOCKED', permission };
    }
  }
  inFlight.set(job.idempotency_key, true);
  try {
    run('UPDATE jobs SET status = ?, attempt_count = attempt_count + 1, lease_until = ?, updated_at = ? WHERE id = ?', [
      'LEASED', new Date(Date.now() + 30_000).toISOString(), nowIso(), job.id,
    ]);
    if (job.kind === 'SEND_OUTREACH') {
      run('UPDATE jobs SET status = ?, outcome_json = ?, updated_at = ? WHERE id = ?', [
        'SEND_STATUS_UNKNOWN',
        JSON.stringify({ note: 'No live mail provider is enabled. Timeout after possible acceptance would also be UNKNOWN, never a blind resend.' }),
        nowIso(),
        job.id,
      ]);
      return { status: 'SEND_STATUS_UNKNOWN' };
    }
    if (['PUBLISH_OWNED', 'UPDATE_OWNED', 'UNPUBLISH_OWNED'].includes(job.kind)) {
      const { executeFromJob } = await import('../publish/executor.js');
      const result = await executeFromJob(job, { role, actor });
      run('UPDATE jobs SET status = ?, outcome_json = ?, updated_at = ? WHERE id = ?', [
        result.jobStatus || 'DONE', JSON.stringify(result), nowIso(), job.id,
      ]);
      return result;
    }
    run('UPDATE jobs SET status = ?, outcome_json = ?, updated_at = ? WHERE id = ?', [
      'DONE', JSON.stringify({ actor }), nowIso(), job.id,
    ]);
    return { status: 'DONE' };
  } finally {
    inFlight.delete(job.idempotency_key);
  }
}

export function simulateProviderTimeout(job) {
  run('UPDATE jobs SET status = ?, outcome_json = ?, updated_at = ? WHERE id = ?', [
    'SEND_STATUS_UNKNOWN',
    JSON.stringify({ reconcile: 'provider_message_id_or_sent_records', resend: false }),
    nowIso(),
    job.id,
  ]);
  return one('SELECT * FROM jobs WHERE id = ?', [job.id]);
}
