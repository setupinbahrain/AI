import fs from 'node:fs';
import path from 'node:path';
import { ROOT, all, run, setConnector } from '../db.js';
import { newId, nowIso } from '../util.js';

const TRANSFORMATION_VERSION = 'dfs-normalize-v1';

export const DATAFORSEO_PRODUCTS = [
  { product: 'BACKLINKS_SUMMARY', endpoint: '/backlinks/summary/live', rankerWrapped: true, entitlement: 'HISTORICAL_ONLY' },
  { product: 'BACKLINKS_LIST', endpoint: '/backlinks/backlinks/live', rankerWrapped: true, entitlement: 'UNVERIFIED_THIS_APP' },
  { product: 'BACKLINKS_ANCHORS', endpoint: '/backlinks/anchors/live', rankerWrapped: false, entitlement: 'UNVERIFIED_THIS_APP' },
  { product: 'REFERRING_DOMAINS', endpoint: '/backlinks/referring_domains/live', rankerWrapped: false, entitlement: 'UNVERIFIED_THIS_APP' },
  { product: 'DOMAIN_INTERSECTION', endpoint: '/backlinks/domain_intersection/live', rankerWrapped: false, entitlement: 'UNVERIFIED_THIS_APP' },
  { product: 'PAGE_INTERSECTION', endpoint: '/backlinks/page_intersection/live', rankerWrapped: false, entitlement: 'UNVERIFIED_THIS_APP' },
  { product: 'NEW_LOST_TIMESERIES', endpoint: '/backlinks/timeseries_new_lost_summary/live', rankerWrapped: false, entitlement: 'UNVERIFIED_THIS_APP' },
  { product: 'SERP_ORGANIC', endpoint: '/serp/google/organic/live/advanced', rankerWrapped: true, entitlement: 'UNVERIFIED_THIS_APP' },
  { product: 'LABS_COMPETITORS_DOMAIN', endpoint: '/dataforseo_labs/google/competitors_domain/live', rankerWrapped: true, entitlement: 'UNVERIFIED_THIS_APP' },
  { product: 'LABS_DOMAIN_INTERSECTION', endpoint: '/dataforseo_labs/google/domain_intersection/live', rankerWrapped: true, entitlement: 'UNVERIFIED_THIS_APP' },
  { product: 'AI_OPTIMIZATION', endpoint: 'account capability', rankerWrapped: false, entitlement: 'ACCOUNT_FLAG_ACCESSIBLE_HISTORICAL' },
  { product: 'SEMRUSH', endpoint: 'none', rankerWrapped: false, entitlement: 'HISTORICAL_DATA_ONLY_NO_LIVE_CLIENT' },
];

function configured() {
  return Boolean(process.env.DATAFORSEO_LOGIN && process.env.DATAFORSEO_PASSWORD);
}

export function dataforseoStatus() {
  const liveEnabled = process.env.DATAFORSEO_LIVE === 'true';
  return {
    provider: 'dataforseo',
    credentialsPresent: configured(),
    liveCallsEnabled: liveEnabled && configured(),
    connectorStatus: liveEnabled && configured() ? 'CONNECTOR_NOT_HARMED_VERIFIED' : 'HISTORICAL_ONLY',
    note: 'Live DataForSEO calls stay off unless DATAFORSEO_LIVE=true. HTTP 200 from Ranker history is not a current entitlement check.',
    products: DATAFORSEO_PRODUCTS,
  };
}

export function importHistoricalBaselines() {
  const dir = path.join(ROOT, 'fixtures', 'historical');
  const files = [
    { file: 'DATAFORSEO_BACKLINK_BASELINE.csv', product: 'BACKLINKS_SUMMARY' },
    { file: 'DATAFORSEO_COMPETITOR_BASELINE.csv', product: 'LABS_COMPETITORS_DOMAIN' },
    { file: 'DATAFORSEO_AI_VISIBILITY_BASELINE.csv', product: 'AI_OPTIMIZATION' },
  ];
  const imported = [];
  for (const item of files) {
    const full = path.join(dir, item.file);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8').trim();
    const [headerLine, ...rows] = text.split(/\r?\n/);
    const headers = headerLine.split(',');
    for (const row of rows) {
      if (!row.trim()) continue;
      const cols = row.split(',');
      const rec = Object.fromEntries(headers.map((h, i) => [h, cols[i] ?? '']));
      const id = newId('obs');
      run(
        `INSERT INTO provider_observations (
          id, provider, product, request_id, dataset_observation_date, fetched_at, market, language,
          coverage, cost_usd, transformation_version, payload_json, live_api, newly_observed_live_link
        ) VALUES (?, 'dataforseo', ?, NULL, ?, ?, NULL, NULL, 'historical csv; not a newly observed live link', 0, ?, ?, 0, 0)`,
        [id, item.product, rec.SOURCE_DATE || rec.SOURCE_DATE || nowIso(), nowIso(), TRANSFORMATION_VERSION, JSON.stringify(rec)],
      );
      imported.push({ id, product: item.product, target: rec.DOMAIN || rec.PROMPT || null });
    }
  }
  setConnector('dataforseo', configured() && process.env.DATAFORSEO_LIVE === 'true' ? 'LIVE_ENABLED' : 'HISTORICAL_ONLY', 'Imported Ranker wave05 CSVs as read-only research');
  setConnector('semrush', 'HISTORICAL_DATA_ONLY', 'No live Semrush client. Ranker stub is documentation-only.');
  return imported;
}

export function listObservations({ product } = {}) {
  if (product) return all('SELECT * FROM provider_observations WHERE product = ? ORDER BY fetched_at DESC', [product]);
  return all('SELECT * FROM provider_observations ORDER BY fetched_at DESC');
}

export async function liveBacklinksSummary() {
  return {
    ok: false,
    status: 'NOT_ENABLED',
    reason: 'DATAFORSEO_LIVE is not enabled in this app. Reuse Ranker HTTP /api/backlinks or copy Ranker services/dataforseo.js under a separate budget log before paying.',
  };
}
