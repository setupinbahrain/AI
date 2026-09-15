import { all, one, run } from '../db.js';
import { newId, nowIso } from '../util.js';
import { updateOpportunity } from '../discovery/engine.js';
import { classifyHost } from '../publish/hosts.js';

export const CANONICAL_LIVE_SNAPSHOT = {
  'https://setupinbahrain.com/': { status: 200, checkedAt: '2026-09-15T15:00:00Z' },
  'https://setupinoman.com/': { status: 200, checkedAt: '2026-09-15T15:00:00Z' },
  'https://setupinoman.com/how-to-register-a-company-in-oman-online/': { status: 200, checkedAt: '2026-09-15T15:00:00Z' },
  'https://setupinoman.com/business-licenses-in-oman/': { status: 200, checkedAt: '2026-09-15T15:00:00Z' },
  'https://setupinoman.com/corporate-bank-account-in-oman/': { status: 200, checkedAt: '2026-09-15T15:00:00Z' },
  'https://setupinoman.com/investor-visa-in-oman/': { status: 200, checkedAt: '2026-09-15T15:00:00Z' },
  'https://setupinoman.com/oman-corporate-banking/': { status: 404, checkedAt: '2026-09-15T15:00:00Z' },
  'https://setupinoman.com/oman-investor-visa/': { status: 404, checkedAt: '2026-09-15T15:00:00Z' },
};

function live(url) {
  const exact = CANONICAL_LIVE_SNAPSHOT[url] || CANONICAL_LIVE_SNAPSHOT[url.endsWith('/') ? url.slice(0, -1) : `${url}/`];
  return exact || { status: 'UNKNOWN', checkedAt: null };
}

export const DEFAULT_ASSETS = [
  {
    projectId: 'proj_bahrain',
    title: 'Business setup in Bahrain',
    canonicalUrl: 'https://setupinbahrain.com/',
    assetType: 'homepage',
    topicCluster: 'bahrain-company-formation',
    intendedAudience: 'Founders considering Bahrain company formation',
    readerNeed: 'How to form a company, obtain a visa, and open a bank account in Bahrain',
  },
  {
    projectId: 'proj_oman',
    title: 'How to Register a Company in Oman Online (2025 Guide)',
    canonicalUrl: 'https://setupinoman.com/how-to-register-a-company-in-oman-online/',
    assetType: 'guide',
    topicCluster: 'oman-company-formation',
    intendedAudience: 'Founders comparing Oman mainland company registration',
    readerNeed: 'Step-by-step mainland CR registration with current approved commercial starting points',
  },
  {
    projectId: 'proj_oman',
    title: 'Investor visa in Oman',
    canonicalUrl: 'https://setupinoman.com/investor-visa-in-oman/',
    assetType: 'guide',
    topicCluster: 'oman-banking-and-residency',
    intendedAudience: 'Investors comparing Oman residency options',
    readerNeed: 'Investor visa process versus longer residency products using approved public facts',
  },
  {
    projectId: 'proj_oman',
    title: 'Corporate bank account in Oman',
    canonicalUrl: 'https://setupinoman.com/corporate-bank-account-in-oman/',
    assetType: 'guide',
    topicCluster: 'oman-banking-and-residency',
    intendedAudience: 'Mainland companies opening an Oman corporate account',
    readerNeed: 'Document sequence after CR issuance; no invented bank fees',
  },
];

export function seedAssets() {
  for (const asset of DEFAULT_ASSETS) {
    if (one('SELECT id FROM assets WHERE canonical_url = ?', [asset.canonicalUrl])) continue;
    const snapshot = live(asset.canonicalUrl);
    const ready = snapshot.status === 200 ? 'live_canonical' : 'canonical_unverified';
    run(
      `INSERT INTO assets (id, project_id, title, canonical_url, asset_type, topic_cluster, country, language, status, approved, readiness, outline_json, original_contribution, sources_json, factual_risks_json, maintenance_owner, approval_source, canonical_live_status, intended_audience, reader_need, review_date, content_version, media_rights, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'en', 'catalog', 0, ?, NULL, NULL, ?, ?, 'content_editor', 'seed_catalog', ?, ?, ?, ?, '1', 'official_site_only', ?)`,
      [
        newId('asset'), asset.projectId, asset.title, asset.canonicalUrl, asset.assetType, asset.topicCluster,
        asset.projectId === 'proj_oman' ? 'OM' : 'BH', ready, JSON.stringify([asset.canonicalUrl]),
        JSON.stringify(['Do not invent fees or legal-entity names']), snapshot.status === 200 ? '200' : String(snapshot.status),
        asset.intendedAudience, asset.readerNeed, snapshot.checkedAt, nowIso(),
      ],
    );
  }
  seedTargetPages();
}

function seedTargetPages() {
  const pages = [
    { projectId: 'proj_bahrain', url: 'https://setupinbahrain.com/', intent: 'commercial', topic: 'bahrain-company-formation', protected: 1 },
    { projectId: 'proj_oman', url: 'https://setupinoman.com/', intent: 'commercial', topic: 'oman-company-formation', protected: 1 },
    { projectId: 'proj_oman', url: 'https://setupinoman.com/how-to-register-a-company-in-oman-online/', intent: 'guide', topic: 'oman-company-formation', protected: 0 },
    { projectId: 'proj_oman', url: 'https://setupinoman.com/corporate-bank-account-in-oman/', intent: 'guide', topic: 'oman-banking-and-residency', protected: 0 },
    { projectId: 'proj_oman', url: 'https://setupinoman.com/investor-visa-in-oman/', intent: 'guide', topic: 'oman-banking-and-residency', protected: 0 },
  ];
  for (const page of pages) {
    if (one('SELECT id FROM target_pages WHERE url = ?', [page.url])) continue;
    const snapshot = live(page.url);
    run(
      `INSERT INTO target_pages (id, project_id, url, primary_intent, topic_cluster, country, language, commercial_relevance, protected_revenue, technical_readiness, content_weaknesses, outreach_readiness)
       VALUES (?, ?, ?, ?, ?, ?, 'en', ?, ?, ?, '', ?)`,
      [newId('page'), page.projectId, page.url, page.intent, page.topic, page.projectId === 'proj_oman' ? 'OM' : 'BH', page.intent === 'commercial' ? 'high' : 'medium', page.protected, snapshot.status === 200 ? 'ready' : 'broken', snapshot.status === 200 ? 'ready' : 'do_not_pitch'],
    );
  }
}

export function listAssets(projectId) {
  return all(projectId ? 'SELECT * FROM assets WHERE project_id = ?' : 'SELECT * FROM assets', projectId ? [projectId] : []);
}

export function pitchableAssets(projectId) {
  return listAssets(projectId).filter((asset) => asset.readiness === 'live_canonical');
}

export function matchAsset(opportunity) {
  const assets = listAssets(opportunity.project_id).filter((asset) => asset.readiness === 'live_canonical');
  const blob = `${opportunity.source_url} ${opportunity.acquisition_reason} ${opportunity.target_page}`.toLowerCase();
  if (blob.includes('oman-corporate-banking') || /setupinoman\.com\/oman-corporate-banking/.test(blob)) {
    const replacement = assets.find((asset) => asset.canonical_url.includes('/corporate-bank-account-in-oman/'));
    if (replacement) {
      return updateOpportunity(opportunity.id, {
        status: 'ELIGIBLE',
        matched_asset_id: replacement.id,
        next_action: 'draft_or_publish_adaptation',
        target_page: replacement.canonical_url,
      });
    }
  }
  if (blob.includes('oman-investor-visa') || /setupinoman\.com\/oman-investor-visa/.test(blob)) {
    const replacement = assets.find((asset) => asset.canonical_url.includes('/investor-visa-in-oman/'));
    if (replacement) {
      return updateOpportunity(opportunity.id, {
        status: 'ELIGIBLE',
        matched_asset_id: replacement.id,
        next_action: 'draft_or_publish_adaptation',
        target_page: replacement.canonical_url,
      });
    }
  }
  const picked = assets.find((asset) => blob.includes('bank') && asset.canonical_url.includes('bank'))
    || assets.find((asset) => blob.includes('visa') && asset.canonical_url.includes('visa'))
    || assets.find((asset) => asset.asset_type === 'guide')
    || assets[0];
  if (!picked) {
    return updateOpportunity(opportunity.id, { status: 'ASSET_NEEDED', next_action: 'create_asset_brief' });
  }
  return updateOpportunity(opportunity.id, {
    status: 'ELIGIBLE',
    matched_asset_id: picked.id,
    next_action: 'draft_or_publish_adaptation',
    target_page: picked.canonical_url,
  });
}

export { classifyHost, live };
