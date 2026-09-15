import { all, one, run } from '../db.js';
import { newId, nowIso } from '../util.js';
import { updateOpportunity } from '../discovery/engine.js';

export const DEFAULT_ASSETS = [
  {
    projectId: 'proj_bahrain',
    title: 'Business setup in Bahrain',
    canonicalUrl: 'https://setupinbahrain.com/',
    assetType: 'homepage',
    topicCluster: 'bahrain-company-formation',
    status: 'approved',
    approved: 1,
    readiness: 'live_canonical',
  },
  {
    projectId: 'proj_oman',
    title: 'How to Register a Company in Oman Online (2025 Guide)',
    canonicalUrl: 'https://setupinoman.com/how-to-register-a-company-in-oman-online/',
    assetType: 'guide',
    topicCluster: 'oman-company-formation',
    status: 'approved',
    approved: 1,
    readiness: 'live_canonical',
  },
  {
    projectId: 'proj_oman',
    title: 'Oman Investor Visa vs Golden Residency',
    canonicalUrl: 'https://setupinoman.com/oman-investor-visa/',
    assetType: 'comparison',
    topicCluster: 'oman-banking-and-residency',
    status: 'approved',
    approved: 1,
    readiness: 'live_canonical',
  },
  {
    projectId: 'proj_oman',
    title: 'Oman corporate banking guide',
    canonicalUrl: 'https://setupinoman.com/oman-corporate-banking/',
    assetType: 'guide',
    topicCluster: 'oman-banking-and-residency',
    status: 'proposed',
    approved: 0,
    readiness: 'ASSET_NEEDED',
    outline: {
      reader_need: 'What documents and sequencing a mainland company uses to open an Oman corporate bank account.',
      evidence_requirement: 'Current bank public requirements plus approved commercial process — no invented fees.',
      original_contribution: 'A maintained sequence map tied to CR issuance, not a scraped fee table.',
      destination: 'new guide, internally linked from the registration guide',
      maintenance_owner: 'content_editor',
      factual_risks: ['Bank fees change; do not freeze a number without a dated source.'],
    },
  },
];

export function seedAssets() {
  for (const asset of DEFAULT_ASSETS) {
    if (one('SELECT id FROM assets WHERE canonical_url = ?', [asset.canonicalUrl])) continue;
    run(
      `INSERT INTO assets (id, project_id, title, canonical_url, asset_type, topic_cluster, country, language, status, approved, readiness, outline_json, original_contribution, sources_json, factual_risks_json, maintenance_owner, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'en', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId('asset'), asset.projectId, asset.title, asset.canonicalUrl, asset.assetType, asset.topicCluster,
        asset.projectId === 'proj_oman' ? 'OM' : 'BH', asset.status, asset.approved, asset.readiness,
        JSON.stringify(asset.outline || null), asset.outline?.original_contribution || null,
        JSON.stringify(asset.outline?.sources || []), JSON.stringify(asset.outline?.factual_risks || []),
        asset.outline?.maintenance_owner || 'content_editor', nowIso(),
      ],
    );
  }
  seedTargetPages();
}

function seedTargetPages() {
  const pages = [
    { projectId: 'proj_bahrain', url: 'https://setupinbahrain.com/', intent: 'commercial', topic: 'bahrain-company-formation', protected: 1, readiness: 'ready' },
    { projectId: 'proj_oman', url: 'https://setupinoman.com/', intent: 'commercial', topic: 'oman-company-formation', protected: 1, readiness: 'ready' },
    { projectId: 'proj_oman', url: 'https://setupinoman.com/how-to-register-a-company-in-oman-online/', intent: 'guide', topic: 'oman-company-formation', protected: 0, readiness: 'ready' },
    { projectId: 'proj_oman', url: 'https://setupinoman.com/oman-investor-visa/', intent: 'comparison', topic: 'oman-banking-and-residency', protected: 0, readiness: 'ready' },
  ];
  for (const page of pages) {
    if (one('SELECT id FROM target_pages WHERE url = ?', [page.url])) continue;
    run(
      `INSERT INTO target_pages (id, project_id, url, primary_intent, topic_cluster, country, language, commercial_relevance, protected_revenue, technical_readiness, content_weaknesses, outreach_readiness)
       VALUES (?, ?, ?, ?, ?, ?, 'en', ?, ?, ?, '', ?)`,
      [newId('page'), page.projectId, page.url, page.intent, page.topic, page.projectId === 'proj_oman' ? 'OM' : 'BH', page.intent === 'commercial' ? 'high' : 'medium', page.protected, page.readiness, page.readiness],
    );
  }
}

export function listAssets(projectId) {
  return all(projectId ? 'SELECT * FROM assets WHERE project_id = ?' : 'SELECT * FROM assets', projectId ? [projectId] : []);
}

export function matchAsset(opportunity) {
  const assets = listAssets(opportunity.project_id).filter((asset) => asset.approved);
  const blob = `${opportunity.source_url} ${opportunity.acquisition_reason} ${opportunity.target_page}`.toLowerCase();
  let picked = assets.find((asset) => blob.includes('bank') && asset.topic_cluster.includes('banking'))
    || assets.find((asset) => blob.includes('visa') && asset.asset_type === 'comparison')
    || assets.find((asset) => asset.asset_type === 'guide')
    || assets[0];
  if (!picked) {
    return updateOpportunity(opportunity.id, { status: 'ASSET_NEEDED', next_action: 'create_asset_brief' });
  }
  const needed = listAssets(opportunity.project_id).find((asset) => asset.readiness === 'ASSET_NEEDED' && blob.includes('bank'));
  if (needed && blob.includes('bank')) {
    return updateOpportunity(opportunity.id, {
      status: 'ASSET_NEEDED',
      matched_asset_id: needed.id,
      next_action: 'brief_missing_banking_guide',
    });
  }
  return updateOpportunity(opportunity.id, {
    status: 'ELIGIBLE',
    matched_asset_id: picked.id,
    next_action: 'draft_outreach',
    target_page: picked.canonical_url,
  });
}
