import { all, one } from '../db.js';
import { getOperatingState, listKillSwitches } from '../security/authorization.js';
import { listPublishingPolicies } from './policy.js';
import { listPublications } from './executor.js';
import { getAdapter, listAdapters } from './adapters/index.js';
import { dataforseoStatus } from '../providers/dataforseo.js';
import { listMaintenance } from './maintenance.js';

function blocker({ capability, missing, owner, nextStep, kind }) {
  return { capability, missing, owner, nextStep, kind };
}

export async function publishingControl(projectId) {
  const operating = getOperatingState();
  const switches = listKillSwitches();
  const policies = listPublishingPolicies(projectId);
  const pubs = listPublications({ projectId });
  const adapters = [];
  for (const name of listAdapters()) {
    const adapter = getAdapter(name);
    const account = await adapter.checkAccount();
    adapters.push({ name, account, implemented: name === 'owned_noticeboard' });
  }

  const ownedSwitch = switches.find((row) => row.control === 'owned_publish' && row.engaged);
  const routesReady = [];
  const routesBlocked = [];
  if (operating.owned_publish_mode !== 'PAUSED' && !ownedSwitch) {
    routesReady.push({
      route: 'owned_noticeboard',
      evidence: 'ADAPTER_VERIFIED',
      note: 'Owned TEST notices only. Production websites are not written.',
    });
  } else {
    routesBlocked.push(blocker({
      capability: 'owned noticeboard publish',
      missing: 'Owner must enable the owned_publish channel. The adapter is implemented.',
      owner: 'OWNER',
      nextStep: 'POST /api/publish/channel with channel owned_publish and mode ENABLED. Keep the seeded publishing policy.',
      kind: 'owner_authorization',
    }));
  }
  routesBlocked.push(blocker({
    capability: 'Postly Facebook Page publish',
    missing: 'Verified Postly API token and Facebook Page admin. Remaining adapter methods are NOT_SUPPORTED.',
    owner: 'OWNER / INTEGRATION_ADMIN',
    nextStep: 'A scheduler menu or VPS UI is not sufficient. Confirm Meta Page access, then extend the Postly adapter.',
    kind: 'account_access',
  }));
  routesBlocked.push(blocker({
    capability: 'WordPress / Ghost / Medium automatic articles',
    missing: 'Public sites are not WordPress or Ghost. Medium is not issuing new API tokens.',
    owner: 'developer',
    nextStep: 'Do not install WordPress on the static sites merely to obtain an API.',
    kind: 'adapter_not_implemented',
  }));
  routesBlocked.push(blocker({
    capability: 'Email outreach send',
    missing: 'Permitted sender and campaign authorization.',
    owner: 'OWNER',
    nextStep: 'Authorize a dedicated mailbox separately. Missing outreach must not block owned publishing.',
    kind: 'owner_authorization',
  }));
  if (!one('SELECT project_id FROM brand_truth WHERE legal_entity_status != ?', ['DO_NOT_INFER_FROM_BRAND'])) {
    routesBlocked.push(blocker({
      capability: 'Legal-entity claims in copy',
      missing: 'Legal entity records remain unverified.',
      owner: 'OWNER',
      nextStep: 'Supply the legal entity before any regulated identity claims. Notices may still link to live canonical pages.',
      kind: 'owner_authorization',
    }));
  }

  const byStatus = pubs.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {});
  const verifiedLive = pubs.filter((row) => row.status === 'VERIFIED_LIVE');
  const byRelationship = verifiedLive.reduce((acc, row) => {
    const key = row.relationship_class || 'unknown';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const maintenance = listMaintenance(projectId);

  return {
    operating,
    killSwitches: switches,
    routesReady,
    routesBlocked,
    accountsConnected: adapters.map((row) => ({
      adapter: row.name,
      status: row.account.status,
      implemented: row.implemented,
      reason: row.account.reason || row.account.note || null,
    })),
    authorizationExpiry: policies.filter((row) => !row.revoked).map((row) => ({ id: row.id, name: row.name, expires_at: row.expires_at })),
    itemsReady: pubs.filter((row) => row.status === 'DRAFT' || row.status === 'POLICY_ELIGIBLE').length,
    jobsInProgress: all("SELECT id FROM jobs WHERE status IN ('QUEUED', 'LEASED') AND kind LIKE '%OWNED%'").length,
    awaitingVerification: pubs.filter((row) => ['PUBLISHED_UNVERIFIED', 'RESULT_UNKNOWN', 'PENDING_MODERATION'].includes(row.status)).length,
    correctionsDue: pubs.filter((row) => row.status === 'CORRECTION_REQUIRED').length + maintenance.filter((row) => row.status === 'open').length,
    verifiedLinksByRelationship: byRelationship,
    publicationCounts: byStatus,
    verifiedLiveCount: verifiedLive.length,
    note: 'Only VERIFIED_LIVE counts as live. TEST notices are not earned backlinks. Indexing remains UNKNOWN.',
    costs: all('SELECT * FROM cost_ledger'),
    businessOutcomes: {
      qualifiedVisits: 'NOT_CONNECTED',
      enquiries: 'NOT_CONNECTED',
      joinQuality: 'NOT_CONNECTED',
    },
    dataforseo: dataforseoStatus(),
    durability: durabilitySnapshot(verifiedLive),
    maintenance,
  };
}

function durabilitySnapshot(rows) {
  const now = Date.now();
  const buckets = { d30: { eligible: 0, available: 0 }, d90: { eligible: 0, available: 0 }, d180: { eligible: 0, available: 0 } };
  for (const row of rows) {
    const age = now - Date.parse(row.created_at);
    for (const [key, days] of [['d30', 30], ['d90', 90], ['d180', 180]]) {
      if (age >= days * 86400000) {
        buckets[key].eligible += 1;
        if (row.status === 'VERIFIED_LIVE') buckets[key].available += 1;
      }
    }
  }
  return { ...buckets, note: 'New publications do not receive a 90-day durability score.' };
}
