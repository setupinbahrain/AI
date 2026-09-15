import { beforeEach, afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { resetDb, closeDb, all, one, run } from '../src/db.js';
import { bootstrap, discoverCompetitorGap } from '../src/workflow.js';
import { qualifyOpportunity } from '../src/qualification/score.js';
import { discoverFromHistorical, getOpportunity, listOpportunities } from '../src/discovery/engine.js';
import { matchAsset, listAssets } from '../src/assets/library.js';
import { createAuthorization, pauseAllOutgoing, setChannelMode, assertExternalAction } from '../src/security/authorization.js';
import { listPublishingPolicies, revokePublishingPolicy } from '../src/publish/policy.js';
import { executePublication, reconcilePublication, listPublications } from '../src/publish/executor.js';
import { getAdapter } from '../src/publish/adapters/index.js';
import { readPublishedHtml } from '../src/publish/adapters/owned-noticeboard.js';
import { ingestActivationMessage } from '../src/publish/mailbox.js';
import { publishingControl } from '../src/publish/control.js';
import { enqueueJob } from '../src/jobs/queue.js';

beforeEach(() => {
  process.env.AUTHORITY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-pub-'));
  delete process.env.AUTHORITY_PUBLIC_BASE;
  resetDb();
  bootstrap();
});

afterEach(() => {
  closeDb();
});

function enableOwnedPublish(projectId = 'proj_bahrain') {
  setChannelMode('owned_publish', 'ENABLED', 'owner');
  const policy = listPublishingPolicies(projectId).find((row) => row.adapter === 'owned_noticeboard');
  const authz = createAuthorization({
    projectId,
    permittedActions: ['draft', 'publish', 'update'],
    permittedStrategies: ['RESOURCE_PAGE'],
    sendingLimits: { perDay: 0 },
    spendingLimitUsd: 0,
    notes: 'Owned noticeboard TEST only. Not an earned backlink.',
  });
  return { policy, authz };
}

describe('prototype qualification repairs', () => {
  it('does not treat long page text as HIGH evidence confidence', () => {
    const created = discoverCompetitorGap({
      projectId: 'proj_bahrain',
      citations: [{ sourceUrl: 'https://long.example/page', citedDomains: ['bahrainbusinesshub.com'], reason: 'resource page' }],
    });
    const row = qualifyOpportunity(getOpportunity(created[0].id), {
      pageTitle: 'Notes',
      pageText: 'company formation '.repeat(800),
    });
    assert.equal(row.evidence_confidence, 'LOW');
  });

  it('does not treat the word chamber as editorial credibility', () => {
    const created = discoverCompetitorGap({
      projectId: 'proj_bahrain',
      citations: [{ sourceUrl: 'https://blog.example/chamber-word', citedDomains: ['bahrainbusinesshub.com'], reason: 'resource page' }],
    });
    const row = qualifyOpportunity(getOpportunity(created[0].id), {
      pageTitle: 'Bahrain company formation',
      pageText: 'This chamber chamber chamber page mentions company formation in Bahrain. Contact the editor.',
    });
    assert.equal(row.value_components.chamber_word_ignored, true);
    assert.ok(row.value_components.editorial_credibility < 16);
  });

  it('does not treat the word setup as a verified competitor citation', () => {
    const created = discoverCompetitorGap({
      projectId: 'proj_bahrain',
      citations: [{ sourceUrl: 'https://news.example/setup-word', citedDomains: ['bahrainbusinesshub.com'], reason: 'resource page' }],
    });
    const row = qualifyOpportunity(getOpportunity(created[0].id), {
      pageTitle: 'Bahrain company formation',
      pageText: 'How to setup a company in Bahrain. Contact for company formation help.',
    });
    assert.equal(row.value_components.setup_word_is_not_competitor_citation, true);
    assert.notEqual(row.qualification.why_they_cite.startsWith('Hyperlink'), true);
  });

  it('does not treat seed catalog rows as editorial approval', () => {
    const assets = listAssets('proj_bahrain');
    assert.ok(assets.length);
    assert.ok(assets.every((asset) => asset.approved === 0));
    assert.ok(assets.every((asset) => asset.approval_source === 'seed_catalog'));
  });

  it('maps outdated Oman banking/visa URLs to live canonical pages', () => {
    const created = discoverCompetitorGap({
      projectId: 'proj_oman',
      citations: [{
        sourceUrl: 'https://example.test/oman-list',
        citedDomains: ['investoman.om'],
        targetPage: 'https://setupinoman.com/oman-corporate-banking/',
        reason: 'Resource still points at oman-corporate-banking',
      }],
    });
    const matched = matchAsset(getOpportunity(created[0].id));
    assert.match(matched.target_page, /corporate-bank-account-in-oman/);
    assert.notEqual(matched.status, 'ASSET_NEEDED');
  });

  it('does not turn historical DataForSEO summaries into publisher opportunities', () => {
    const result = discoverFromHistorical('proj_bahrain');
    assert.equal(result.researchOnly, true);
    assert.equal(result.created.length, 0);
    const historical = listOpportunities({ projectId: 'proj_bahrain' }).filter((row) => String(row.source_url).startsWith('historical://'));
    assert.equal(historical.length, 0);
  });

  it('does not treat a model-like score as publication permission', () => {
    const created = discoverCompetitorGap({
      projectId: 'proj_bahrain',
      citations: [{ sourceUrl: 'https://fit.example/resources', citedDomains: ['bahrainbusinesshub.com'], reason: 'resource page' }],
    });
    const row = qualifyOpportunity(getOpportunity(created[0].id), {
      pageTitle: 'Bahrain company formation resources',
      pageText: 'A resource list of Bahrain company formation and visa guides. Contact the editor.',
    });
    assert.equal(row.automation_eligibility, 'research-only');
    assert.match(row.value_components.note, /not publication permission/i);
  });
});

describe('owned noticeboard adapter', () => {
  it('proves create → publish → retrieve → correct without duplicates', async () => {
    const { policy, authz } = enableOwnedPublish();
    const asset = listAssets('proj_bahrain')[0];
    const draft = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset,
      action: 'createDraft',
      test: true,
    });
    assert.equal(draft.ok, true);
    assert.equal(draft.publication.status, 'DRAFT');

    const published = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset,
      action: 'publish',
      test: true,
    });
    assert.equal(published.ok, true);
    assert.equal(published.publication.status, 'VERIFIED_LIVE');
    assert.equal(published.publication.test_label, 'TEST');
    assert.equal(published.publication.relationship_class, 'TEST');
    assert.equal(published.classified.flags.LINK_OBSERVED, true);
    assert.match(published.publication.body_html, /TEST owned notice/);
    assert.equal(published.newsletter_delivery, false);

    const adapter = getAdapter('owned_noticeboard');
    const retrieved = await adapter.getPublication({
      projectId: 'proj_bahrain',
      slug: published.publication.slug,
      provider_id: published.publication.provider_id,
    });
    assert.equal(retrieved.status, 'ok');
    assert.match(retrieved.body_html, /setupinbahrain.com/);

    const duplicate = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset,
      action: 'publish',
      test: true,
    });
    assert.equal(duplicate.duplicate || duplicate.skipped, true);
    assert.equal(listPublications({ projectId: 'proj_bahrain' }).filter((row) => row.status === 'VERIFIED_LIVE').length, 1);

    run('UPDATE assets SET reader_need = ?, content_version = ? WHERE id = ?', [
      'Updated reader need: current Bahrain formation path on the live homepage.',
      '2',
      asset.id,
    ]);
    const refreshed = listAssets('proj_bahrain').find((item) => item.id === asset.id);
    const corrected = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset: refreshed,
      action: 'updatePublication',
      test: true,
    });
    assert.equal(corrected.ok, true);
    assert.equal(corrected.publication.status, 'VERIFIED_LIVE');
    assert.match(corrected.publication.body_html, /Updated reader need/);
    const versions = all('SELECT * FROM publication_versions WHERE publication_id = ?', [published.publication.id]);
    assert.ok(versions.length >= 2);
  });

  it('marks timeout after possible publication as RESULT_UNKNOWN and reconciles instead of duplicating', async () => {
    const { policy, authz } = enableOwnedPublish();
    const asset = listAssets('proj_bahrain')[0];
    const timed = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset,
      action: 'publish',
      simulateTimeout: true,
      test: true,
    });
    assert.equal(timed.publication.status, 'RESULT_UNKNOWN');
    assert.equal(timed.reconcile, true);
    const html = readPublishedHtml('proj_bahrain', timed.publication.slug);
    assert.ok(html);
    const reconciled = await reconcilePublication(timed.publication.id);
    assert.equal(reconciled.publication.status, 'VERIFIED_LIVE');
    const again = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset,
      action: 'publish',
      test: true,
    });
    assert.equal(again.duplicate || again.skipped, true);
  });

  it('does not overwrite when the current file differs from the expected version', async () => {
    const { policy, authz } = enableOwnedPublish();
    const asset = listAssets('proj_bahrain')[0];
    const published = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset,
      action: 'publish',
      test: true,
    });
    const file = path.join(process.env.AUTHORITY_DATA_DIR, 'published', 'proj_bahrain', `${published.publication.slug}.html`);
    fs.writeFileSync(file, '<html><body>Independent edit</body></html>');
    const conflicted = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset,
      action: 'updatePublication',
      expectedHtml: published.publication.submitted_html,
      test: true,
    });
    assert.equal(conflicted.ok, false);
    assert.equal(conflicted.reason, 'INDEPENDENT_EDITS');
  });

  it('serves the notice over HTTP with TEST disclosure', async () => {
    const { policy, authz } = enableOwnedPublish();
    const asset = listAssets('proj_bahrain')[0];
    const published = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset,
      action: 'publish',
      test: true,
    });
    const server = await new Promise((resolve) => {
      const s = http.createServer((req, res) => {
        const html = readPublishedHtml('proj_bahrain', published.publication.slug);
        if (!html) {
          res.writeHead(404);
          res.end('missing');
          return;
        }
        res.writeHead(200, { 'content-type': 'text/html', 'x-robots-tag': 'noindex, nofollow' });
        res.end(html);
      });
      s.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const { port } = server.address();
      const res = await fetch(`http://127.0.0.1:${port}/published`);
      const body = await res.text();
      assert.equal(res.status, 200);
      assert.match(body, /TEST owned notice/);
      assert.match(body, /setupinbahrain.com/);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('keeps outreach pause from blocking owned publishing', async () => {
    const { policy, authz } = enableOwnedPublish();
    pauseAllOutgoing('owner');
    const send = assertExternalAction({ role: 'OWNER', action: 'send', projectId: 'proj_bahrain', authorizationId: authz.id });
    assert.equal(send.allowed, false);
    const asset = listAssets('proj_bahrain')[0];
    const published = await executePublication({
      projectId: 'proj_bahrain',
      policyId: policy.id,
      authorizationId: authz.id,
      adapter: 'owned_noticeboard',
      destinationAccount: 'noticeboard:proj_bahrain',
      asset,
      action: 'publish',
      test: true,
    });
    assert.equal(published.ok, true);
    assert.equal(published.publication.status, 'VERIFIED_LIVE');
  });

  it('stops queued owned writes when the publishing policy is revoked', () => {
    enableOwnedPublish();
    enqueueJob({
      projectId: 'proj_bahrain',
      kind: 'PUBLISH_OWNED',
      idempotencyKey: 'owned:queued:1',
      authorizationId: one('SELECT id FROM authorizations').id,
    });
    const policy = listPublishingPolicies('proj_bahrain')[0];
    revokePublishingPolicy(policy.id);
    const job = one("SELECT * FROM jobs WHERE idempotency_key = 'owned:queued:1'");
    assert.equal(job.status, 'CANCELLED');
  });
});

describe('mailbox and unsupported adapters', () => {
  it('rejects activation mail without correlating an app-initiated transaction and never stores OTP', () => {
    const result = ingestActivationMessage({
      expectedRecipient: 'platforms@setupinbahrain.com',
      actualRecipient: 'platforms@setupinbahrain.com',
      expectedPlatform: 'postly',
      platform: 'postly',
      providerAuthenticated: false,
      correlationId: 'txn_1',
      initiatedTransactionId: 'txn_other',
      links: ['https://evil.example/activate?token=SECRETOTP123'],
      body: 'Your OTP is SECRETOTP123',
    });
    assert.equal(result.storeOtp, false);
    assert.equal(result.token, null);
    assert.equal(result.followLinks, false);
    const stored = all('SELECT * FROM mailbox_events');
    assert.ok(stored.every((row) => !String(row.redacted_note || '').includes('SECRETOTP123')));
  });

  it('labels Postly as account-unverified rather than as a missing adapter', async () => {
    const control = await publishingControl('proj_bahrain');
    const postly = control.accountsConnected.find((row) => row.adapter === 'postly');
    assert.equal(postly.implemented, false);
    assert.equal(postly.status, 'ACCOUNT_ACCESS_UNVERIFIED');
    const kinds = control.routesBlocked.map((row) => row.kind);
    assert.ok(kinds.includes('owner_authorization'));
    assert.ok(kinds.includes('adapter_not_implemented'));
    assert.ok(kinds.includes('account_access'));
    const postlyAdapter = getAdapter('postly');
    const published = await postlyAdapter.publish();
    assert.equal(published.status, 'NOT_SUPPORTED');
  });
});
