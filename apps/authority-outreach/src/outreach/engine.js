import { all, one, run } from '../db.js';
import { PLAYBOOKS, REPLY_CLASSES } from '../constants.js';
import { newId, nowIso } from '../util.js';
import { assertExternalAction } from '../security/authorization.js';
import { updateOpportunity } from '../discovery/engine.js';

export function isSuppressed({ projectId, email, domain }) {
  const rows = all('SELECT * FROM suppression');
  return rows.find((row) => {
    const emailHit = row.email && email && row.email.toLowerCase() === email.toLowerCase();
    const domainHit = row.domain && domain && row.domain.toLowerCase() === domain.toLowerCase();
    if (!emailHit && !domainHit) return false;
    if (!row.project_id) return true;
    return row.project_id === projectId;
  });
}

export function addSuppression({ projectId = null, email = null, domain = null, reason, source = 'manual' }) {
  const id = newId('sup');
  run(
    'INSERT INTO suppression (id, project_id, email, domain, reason, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, projectId, email, domain, reason, source, nowIso()],
  );
  return one('SELECT * FROM suppression WHERE id = ?', [id]);
}

function evidenceOrThrow(claim, evidence) {
  if (!evidence) throw new Error(`PERSONALIZATION_WITHOUT_EVIDENCE:${claim}`);
}

export function draftOutreach({ opportunity, asset, playbook = 'RESOURCE_PAGE', retrievedSnippet }) {
  if (!PLAYBOOKS.includes(playbook)) throw new Error('UNKNOWN_PLAYBOOK');
  evidenceOrThrow('retrieved_page', retrievedSnippet);
  if (/I loved your|world.?class|#1|guaranteed ranking/i.test(retrievedSnippet || '')) {
    throw new Error('FABRICATED_COMPLIMENT_PATTERN');
  }
  const subject = `Resource suggestion for ${opportunity.publisher_org || opportunity.source_domain}`;
  const body = [
    `Your page ${opportunity.source_url} references ${retrievedSnippet.slice(0, 140).replace(/\s+/g, ' ')}.`,
    `Our maintained page ${asset.canonical_url} covers ${asset.title}, including currently approved public facts for this market.`,
    'It may be useful for readers comparing company-formation resources.',
    'Would you consider reviewing it for inclusion? You should choose whether to link and how to describe the source.',
  ].join('\n');
  if (/passport|CPR|customer correspondence|invoice/i.test(body)) throw new Error('SENSITIVE_LEAK');
  return {
    playbook,
    subject,
    body,
    evidence: {
      retrievedSnippet: retrievedSnippet.slice(0, 500),
      asset: asset.canonical_url,
      claim_basis: 'page_retrieved_and_approved_asset',
    },
    internal_only: ['Do not send internal evidence or confidential notes.'],
  };
}

export function queueOrSend({ role, projectId, campaignId, authorizationId, opportunity, draft, toEmail, domain, actor }) {
  const suppressed = isSuppressed({ projectId, email: toEmail, domain });
  if (suppressed) {
    return { send_status: 'SUPPRESSED', reason: suppressed.reason };
  }
  const permission = assertExternalAction({
    role, action: 'send', projectId, campaignId, authorizationId, strategy: draft.playbook,
  });
  const id = newId('msg');
  const sendStatus = permission.allowed ? 'QUEUED_FOR_PROVIDER' : 'DRAFT_ONLY';
  run(
    `INSERT INTO outreach_messages (id, job_id, campaign_id, project_id, opportunity_id, playbook, to_email, subject, body, evidence_json, send_status, created_at)
     VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, campaignId || null, projectId, opportunity.id, draft.playbook, toEmail, draft.subject, draft.body, JSON.stringify(draft.evidence), sendStatus, nowIso()],
  );
  updateOpportunity(opportunity.id, {
    status: sendStatus === 'DRAFT_ONLY' ? 'DRAFT_READY' : 'AUTHORIZED',
    next_action: sendStatus === 'DRAFT_ONLY' ? 'await_send_permission' : 'wait_for_reply',
  });
  if (!permission.allowed) {
    return { id, send_status: 'DRAFT_ONLY', reason: permission.reason, permission };
  }
  return { id, send_status: sendStatus, permission };
}

export function classifyReply(text) {
  const t = text.toLowerCase();
  if (/unsubscribe|do not contact|remove me/.test(t)) return 'DO_NOT_CONTACT';
  if (/not interested|no thank/.test(t)) return 'DECLINED';
  if (/out of office|maternity|vacation/.test(t)) return 'OUT_OF_OFFICE';
  if (/mailbox (full|unavailable)|undeliverable/.test(t)) return 'BOUNCE';
  if (/spam complaint|abuse@/.test(t)) return 'COMPLAINT';
  if (/sponsor|paid placement|media kit/.test(t)) return 'SPONSORSHIP_PROPOSAL';
  if (/link exchange|reciprocal/.test(t)) return 'LINK_EXCHANGE_REQUEST';
  if (/we published|the article is live|url is/.test(t)) return 'PUBLISHED_CLAIM';
  if (/can you send|more information|word count/.test(t)) return 'INFORMATION_REQUEST';
  if (/guest post brief|editorial guidelines/.test(t)) return 'EDITORIAL_REQUEST';
  if (/interested|sounds good|send the asset/.test(t)) return 'INTERESTED';
  return 'UNKNOWN';
}

export function recordReply({ projectId, opportunityId, campaignId, text }) {
  const classification = classifyReply(text);
  const id = newId('rpl');
  run(
    `INSERT INTO replies (id, project_id, opportunity_id, campaign_id, classification, raw_excerpt, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, projectId, opportunityId, campaignId || null, classification, text.slice(0, 500), nowIso()],
  );
  if (['DECLINED', 'DO_NOT_CONTACT', 'COMPLAINT'].includes(classification)) {
    updateOpportunity(opportunityId, { status: classification === 'DECLINED' ? 'CLOSED' : 'SUPPRESSED', next_action: 'do_not_follow_up' });
  } else {
    updateOpportunity(opportunityId, { status: 'IN_DISCUSSION', next_action: 'human_reclassify_before_followup' });
  }
  return { id, classification, followUpsPaused: true, escalate: ['SPONSORSHIP_PROPOSAL', 'LINK_EXCHANGE_REQUEST'].includes(classification) };
}

export { REPLY_CLASSES };
