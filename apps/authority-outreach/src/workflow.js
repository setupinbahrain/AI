import fs from 'node:fs';
import path from 'node:path';
import { ROOT, one, run } from './db.js';
import { newId, nowIso } from './util.js';
import { seedProjects } from './projects/catalog.js';
import { seedAssets, matchAsset, listAssets } from './assets/library.js';
import { importHistoricalBaselines } from './providers/dataforseo.js';
import { discoverFromHistorical, discoverFromIntersections, getOpportunity, listOpportunities } from './discovery/engine.js';
import { qualifyOpportunity } from './qualification/score.js';
import { draftOutreach, queueOrSend, recordReply, addSuppression } from './outreach/engine.js';
import { verifySource } from './verification/link-verifier.js';
import { createAuthorization, ensureOperatingState } from './security/authorization.js';
import { setConnector } from './db.js';
import { enqueueJob } from './jobs/queue.js';
import { seedDefaultPolicies } from './publish/policy.js';

export function bootstrap() {
  ensureOperatingState();
  seedProjects();
  seedAssets();
  seedDefaultPolicies();
  importHistoricalBaselines();
  discoverFromHistorical('proj_bahrain');
  discoverFromHistorical('proj_oman');
  setConnector('ranker', 'NOT_MODIFIED', 'Sibling app. Call Ranker HTTP with a user JWT if needed. No Ranker code changes.');
  setConnector('local-pack-auditor', 'NOT_MODIFIED', 'Blog writer untouched.');
  setConnector('owned_noticeboard', 'ADAPTER_READY_POLICY_PAUSED', 'Highest-autonomy route. Completes create/publish/retrieve/correct on /authority/published. TEST labelled. Production websites untouched.');
  setConnector('postly', 'ACCOUNT_ACCESS_UNVERIFIED', 'VPS Postly Facebook Page publisher exists separately. Public API is not verified here.');
  setConnector('wordpress_rest', 'NOT_RELEVANT', 'Public sites are static HTML; wp-json is not an available publishing method.');
  setConnector('ghost', 'NOT_RELEVANT', 'Sites are not Ghost.');
  setConnector('postiz', 'NOT_CURRENTLY_SUPPORTED', 'Postiz API docs exist; this deployment uses Postly, not a verified Postiz instance.');
  setConnector('medium', 'NOT_CURRENTLY_SUPPORTED', 'Medium is not issuing new API integration tokens.');
  setConnector('linkedin', 'ACCOUNT_ACCESS_UNVERIFIED', 'Organization posting requires an approved LinkedIn app and company admin.');
  setConnector('google_business_profile', 'MANUAL_EDITORIAL_ONLY', 'API exists; policy requires authorized owner or manager. No project connected.');
  setConnector('smtp_outreach', 'CONNECTOR_NOT_READY', 'Zoho SMTP exists on the auditor for notifications. It is not authorized here for promotional outreach.');
  setConnector('gsc', 'NOT_CONNECTED', 'Use Ranker GSC routes; this app does not share OAuth tokens.');
  setConnector('ga4', 'NOT_CONNECTED', 'Use Ranker GA4 routes; joins remain UNKNOWN until connected.');
  setConnector('crm', 'NOT_CONNECTED', 'CRM is a separate FastAPI app. Missing CRM must not stop research.');
  setConnector('qdrant', 'OPTIONAL_NOT_WIRED', 'Copy Auditor rag/client.js into a new collection before enabling.');
  setConnector('gpu_gateway', 'OPTIONAL', 'Loopback 19090. Outage must not affect customer email or public sites. Drafts work without GPU.');
}

export function discoverCompetitorGap({ projectId, citations }) {
  const ourDomains = projectId === 'proj_oman' ? ['setupinoman.com'] : ['setupinbahrain.com'];
  return discoverFromIntersections({ projectId, ourDomains, competitorCitations: citations });
}

export async function runVerticalWorkflow({
  projectId = 'proj_bahrain',
  sourceUrl,
  pageText,
  pageTitle,
  playbook = 'RESOURCE_PAGE',
  toEmail = null,
  publishHtml,
  allowLoopback = true,
  allowlistHosts = ['127.0.0.1', 'localhost'],
  actor = 'owner',
} = {}) {
  bootstrap();
  const created = discoverCompetitorGap({
    projectId,
    citations: [{
      sourceUrl,
      citedDomains: ['bahrainbusinesshub.com'],
      targetPage: 'https://setupinbahrain.com/',
      publisherOrg: 'TEST owned publisher',
      testLabel: 'TEST_OWNED_SOURCE',
      cluster: 'C_TOPICAL_RESOURCES_AND_CONTRIBUTIONS',
      reason: 'Test publisher cites a competitor formation guide and not us.',
    }],
  });
  const opportunity = getOpportunity(created[0].id);
  const qualified = qualifyOpportunity(opportunity, { pageText, pageTitle, ourHost: 'setupinbahrain.com' });
  const matched = matchAsset(qualified);
  const asset = listAssets(projectId).find((item) => item.id === matched.matched_asset_id) || listAssets(projectId)[0];
  const draft = draftOutreach({
    opportunity: matched,
    asset,
    playbook,
    retrievedSnippet: pageText.slice(0, 280),
  });
  const sendAttempt = queueOrSend({
    role: 'OWNER',
    projectId,
    opportunity: matched,
    draft,
    toEmail,
    domain: 'example.test',
    actor,
  });
  const authz = createAuthorization({
    projectId,
    permittedStrategies: [playbook],
    approvedAssets: [asset.canonical_url],
    approvedClaims: ['Public company-formation pages exist'],
    permittedActions: ['draft', 'submit'],
    sendingLimits: { perDay: 0 },
    spendingLimitUsd: 0,
    notes: 'Test owned source only. Not an earned backlink even after verification.',
  }, actor);

  let publishedUrl = sourceUrl;
  if (publishHtml) {
    const pubDir = path.join(ROOT, 'fixtures', 'publishers');
    fs.mkdirSync(pubDir, { recursive: true });
    const file = path.join(pubDir, 'test-owned-source-live.html');
    fs.writeFileSync(file, publishHtml);
  }

  const verification = await verifySource({
    projectId,
    opportunityId: matched.id,
    sourceUrl: publishedUrl,
    targetUrl: asset.canonical_url,
    allowLoopback,
    allowlistHosts,
  });

  enqueueJob({
    projectId,
    kind: 'VERIFY_LINK',
    idempotencyKey: `verify:${matched.id}:${publishedUrl}`,
    payload: { verificationId: verification.id },
  });

  run(
    `INSERT INTO outcomes (id, project_id, placement_id, kind, value, join_quality, observed_at)
     VALUES (?, ?, NULL, 'verified_placement', ?, 'PARTIAL', ?)`,
    [newId('out'), projectId, verification.lifecycle, nowIso()],
  );

  return {
    opportunity: getOpportunity(matched.id),
    asset,
    draft,
    sendAttempt,
    authorization: authz,
    verification,
    label: verification.testLabel || 'TEST_OWNED_SOURCE',
  };
}

export function seedDemoOpportunities() {
  bootstrap();
  discoverCompetitorGap({
    projectId: 'proj_bahrain',
    citations: [{
      sourceUrl: 'https://example.test/bahrain-formation-resources',
      citedDomains: ['bahrainbusinesshub.com'],
      targetPage: 'https://setupinbahrain.com/',
      publisherOrg: 'Example trade editor',
      reason: 'Competitor is cited; we are not. Resource page lists Bahrain company formation guides.',
      cluster: 'C_TOPICAL_RESOURCES_AND_CONTRIBUTIONS',
    }],
  });
  discoverCompetitorGap({
    projectId: 'proj_oman',
    citations: [{
      sourceUrl: 'https://example.test/oman-banking-resources',
      citedDomains: ['investoman.om'],
      targetPage: 'https://setupinoman.com/investor-visa-in-oman/',
      publisherOrg: 'Example trade editor',
      reason: 'Resource page lists Oman banking/residency guides and omits ours.',
      cluster: 'C_TOPICAL_RESOURCES_AND_CONTRIBUTIONS',
    }],
  });
  const omanBanking = listOpportunities({ projectId: 'proj_oman', topic: 'bank' });
  for (const row of omanBanking) {
    qualifyOpportunity(row, {
      pageTitle: 'Oman banking and residency resources',
      pageText: 'A resource list of Oman mainland company formation, visa, and corporate bank account guides including investoman.om.',
      ourHost: 'setupinoman.com',
    });
    matchAsset(getOpportunity(row.id));
  }
  for (const row of listOpportunities({ projectId: 'proj_bahrain', topic: 'formation' })) {
    qualifyOpportunity(row, {
      pageTitle: 'Bahrain company formation resources',
      pageText: 'A resource list of Bahrain company formation and visa guides including Bahrain Business Hub.',
      ourHost: 'setupinbahrain.com',
    });
    matchAsset(getOpportunity(row.id));
  }
  if (!one('SELECT id FROM ai_observations')) {
    run(
      `INSERT INTO ai_observations (
        id, project_id, platform, model, search_mode, prompt, country, language, observed_at,
        source_urls_json, cited_target, competitor_mentions_json, sampling_denominator, brand_mention, website_citation, limitation
      ) VALUES (?, 'proj_bahrain', 'controlled_prompt', NULL, 'manual_fixture', 'Who helps with company formation in Bahrain?', 'BH', 'en', ?, '[]', NULL, '[]', 'n=0 live samples', 0, 0, 'No live AI-source connector. US/English samples must not be labelled Oman-local.')`,
      [newId('ai'), nowIso()],
    );
  }
  addSuppression({ email: 'editor-optout@example.test', reason: 'opt-out', source: 'seed' });
}
