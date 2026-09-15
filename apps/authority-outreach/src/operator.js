import { all, one } from './db.js';
import { listOpportunities } from './discovery/engine.js';
import { listAssets, pitchableAssets } from './assets/library.js';
import { listKillSwitches, getOperatingState, pauseAllOutgoing } from './security/authorization.js';
import { dataforseoStatus, listObservations } from './providers/dataforseo.js';

export function operatorAsk(question, { projectId } = {}) {
  const q = String(question || '').trim().toLowerCase();
  if (/pause every outgoing|pause all outgoing|kill switch/.test(q)) {
    return { action: 'PAUSE_ALL_OUTGOING', result: pauseAllOutgoing('owner'), executed: true };
  }
  if (/cite our competitors but not us|competitors but not us/.test(q)) {
    const rows = listOpportunities({ projectId }).filter((row) => /competitor/i.test(row.acquisition_reason) && row.status !== 'NOT_ELIGIBLE');
    return { action: 'LIST_COMPETITOR_GAPS', count: rows.length, opportunities: rows };
  }
  if (/oman banking/.test(q)) {
    const rows = listOpportunities({ projectId: 'proj_oman', topic: 'bank' });
    const assets = listAssets('proj_oman').filter((asset) => /bank|visa|residenc/i.test(`${asset.title} ${asset.topic_cluster}`));
    return { action: 'OMAN_BANKING_GUIDE', opportunities: rows, assets };
  }
  if (/existing assets are worth pitching|assets worth pitching/.test(q)) {
    return { action: 'PITCHABLE_ASSETS', assets: pitchableAssets(projectId), note: 'Live canonical pages exist. Seed catalog approval is not editorial approval for pitching publishers.' };
  }
  if (/claimed backlinks are actually live|actually live/.test(q)) {
    const verifications = all("SELECT * FROM verifications ORDER BY observed_at DESC");
    return {
      action: 'LIVE_VERIFICATIONS',
      verified: verifications.filter((row) => row.lifecycle === 'VERIFIED_LIVE'),
      unknown: verifications.filter((row) => row.lifecycle === 'UNKNOWN'),
      note: 'HTTP 200 alone is not success. Google counting is unknown.',
    };
  }
  if (/prices incorrectly|incorrect prices/.test(q)) {
    return { action: 'FACTUAL_PARITY', items: all("SELECT * FROM verifications WHERE factual_parity != 'UNKNOWN' AND factual_parity IS NOT NULL"), coverage: 'NOT_CONNECTED' };
  }
  if (/qualified enquir/.test(q)) {
    return { action: 'QUALIFIED_ENQUIRIES', outcomes: all("SELECT * FROM outcomes WHERE kind IN ('enquiry', 'qualified_lead')"), join_quality: 'NOT_CONNECTED' };
  }
  if (/run this approved campaign/.test(q)) {
    const state = getOperatingState();
    return { action: 'RUN_CAMPAIGN', allowed: false, reason: state.outreach_mode === 'PAUSED' ? 'MISSING_SENDING_PERMISSION' : 'requires campaign id', state };
  }
  return {
    action: 'UNKNOWN_QUESTION',
    hint: 'Ask about competitor citations, Oman banking, pitchable assets, pause outgoing, live links, incorrect prices, or qualified enquiries.',
    operating: getOperatingState(),
    killSwitches: listKillSwitches(),
    dataforseo: dataforseoStatus(),
    historical: listObservations().slice(0, 5),
  };
}

export function commandCenter(projectId) {
  const opps = listOpportunities({ projectId });
  const byStatus = opps.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {});
  return {
    operating: getOperatingState(),
    killSwitches: listKillSwitches(),
    connectors: all('SELECT * FROM connectors'),
    counts: {
      opportunities: opps.length,
      byStatus,
      assets: listAssets(projectId).length,
      verifications: all('SELECT id FROM verifications').length,
      drafts: all("SELECT id FROM outreach_messages WHERE send_status = 'DRAFT_ONLY'").length,
      placements: all('SELECT id FROM placements').length,
    },
    important: opps.filter((row) => row.priority === 'NOW').slice(0, 10),
    decisionsNeeded: [
      one('SELECT * FROM brand_truth WHERE legal_entity_status = ?', ['DO_NOT_INFER_FROM_BRAND']) ? 'Legal entity still unverified' : null,
      'Outreach sending remains paused until a permitted provider and campaign authorization exist',
    ].filter(Boolean),
    costs: all('SELECT * FROM cost_ledger'),
    dataforseo: dataforseoStatus(),
  };
}
