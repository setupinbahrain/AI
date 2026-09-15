import { CLUSTERS, EXCLUDED_METHODS } from '../constants.js';
import { all, one, run } from '../db.js';
import { hostOf, newId, nowIso } from '../util.js';

const DEFAULT_COMPETITORS = {
  proj_bahrain: ['bahrainbusinesshub.com', 'tamkeen.bh'],
  proj_oman: ['investoman.om', 'oman.om'],
};

function insertOpportunity(row) {
  const existing = one(
    'SELECT id FROM opportunities WHERE project_id = ? AND source_url = ? AND acquisition_reason = ?',
    [row.projectId, row.sourceUrl, row.acquisitionReason],
  );
  if (existing) return existing;
  const id = newId('opp');
  run(
    `INSERT INTO opportunities (
      id, project_id, source_url, source_domain, publisher_org, target_page, cluster, secondary_tags_json,
      acquisition_reason, status, relationship_class, test_label, discovered_at, updated_at, owner, next_action
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'DISCOVERED', ?, ?, ?, ?, 'researcher', 'qualify')`,
    [
      id, row.projectId, row.sourceUrl, row.sourceDomain, row.publisherOrg || row.sourceDomain,
      row.targetPage, row.cluster, JSON.stringify(row.secondaryTags || []),
      row.acquisitionReason, row.relationshipClass || 'unknown', row.testLabel || null,
      nowIso(), nowIso(),
    ],
  );
  return { id };
}

export function discoverFromIntersections({ projectId, ourDomains, competitorCitations }) {
  const ours = new Set(ourDomains.map((d) => d.replace(/^www\./, '')));
  const created = [];
  for (const citation of competitorCitations) {
    const sourceHost = hostOf(citation.sourceUrl) || citation.sourceDomain;
    const citesUs = (citation.citedDomains || []).some((d) => ours.has(d.replace(/^www\./, '')));
    const citesCompetitor = (citation.citedDomains || []).some((d) => !ours.has(d.replace(/^www\./, '')));
    if (!citesCompetitor || citesUs) continue;
    created.push(insertOpportunity({
      projectId,
      sourceUrl: citation.sourceUrl,
      sourceDomain: sourceHost,
      publisherOrg: citation.publisherOrg || sourceHost,
      targetPage: citation.targetPage,
      cluster: citation.cluster || CLUSTERS.TOPICAL_RESOURCES,
      acquisitionReason: citation.reason || 'Competitor is cited; we are not.',
      testLabel: citation.testLabel,
      relationshipClass: citation.relationshipClass || 'independent_editorial',
    }));
  }
  return created;
}

export function discoverFromHistorical(projectId) {
  const rows = all("SELECT * FROM provider_observations WHERE product = 'BACKLINKS_SUMMARY'");
  const created = [];
  for (const row of rows) {
    const payload = row.payload || {};
    if (!String(payload.DOMAIN || '').includes(projectId === 'proj_oman' ? 'oman' : 'bahrain')) continue;
    created.push(insertOpportunity({
      projectId,
      sourceUrl: `historical://dataforseo/summary/${payload.DOMAIN}`,
      sourceDomain: payload.DOMAIN,
      targetPage: projectId === 'proj_oman' ? 'https://setupinoman.com/' : 'https://setupinbahrain.com/',
      cluster: CLUSTERS.RECLAMATION,
      acquisitionReason: `Historical summary: ${payload.REFERRING_DOMAINS || 'unknown'} referring domains, ${payload.BROKEN_BACKLINKS || 0} broken. Live API response is not a newly observed live link.`,
      relationshipClass: 'provider_estimate',
    }));
  }
  return created;
}

export function defaultCompetitorSet(projectId) {
  return DEFAULT_COMPETITORS[projectId] || [];
}

export function listOpportunities({ projectId, status, topic, q } = {}) {
  let sql = 'SELECT * FROM opportunities WHERE 1=1';
  const params = [];
  if (projectId) {
    sql += ' AND project_id = ?';
    params.push(projectId);
  }
  if (status) {
    sql += ' AND status = ?';
    params.push(status);
  }
  if (topic) {
    sql += ' AND (target_page LIKE ? OR acquisition_reason LIKE ? OR source_url LIKE ?)';
    params.push(`%${topic}%`, `%${topic}%`, `%${topic}%`);
  }
  if (q) {
    sql += ' AND (source_url LIKE ? OR publisher_org LIKE ? OR acquisition_reason LIKE ?)';
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  sql += ' ORDER BY updated_at DESC';
  return all(sql, params);
}

export function getOpportunity(id) {
  return one('SELECT * FROM opportunities WHERE id = ?', [id]);
}

export function updateOpportunity(id, patch) {
  const current = getOpportunity(id);
  if (!current) throw new Error('NOT_FOUND');
  const next = { ...current, ...patch, updated_at: nowIso() };
  run(
    `UPDATE opportunities SET status=?, strategic_value=?, value_components_json=?, evidence_confidence=?,
     effort_json=?, risk=?, automation_eligibility=?, priority=?, qualification_json=?, matched_asset_id=?,
     owner=?, next_action=?, deadline=?, target_page=?, updated_at=? WHERE id=?`,
    [
      next.status, next.strategic_value ?? null, JSON.stringify(next.value_components || next.value_components_json || null),
      next.evidence_confidence ?? null, JSON.stringify(next.effort || next.effort_json || null),
      next.risk ?? null, next.automation_eligibility ?? null, next.priority ?? null,
      JSON.stringify(next.qualification || next.qualification_json || null), next.matched_asset_id ?? null,
      next.owner ?? current.owner, next.next_action ?? current.next_action, next.deadline ?? null,
      next.target_page ?? current.target_page, next.updated_at, id,
    ],
  );
  return getOpportunity(id);
}

export function excludedMethodHit(text) {
  const blob = String(text || '').toLowerCase();
  if (/\bpbn\b|private blog network/.test(blob)) return 'PBN';
  if (/guest.?post package|sale.*backlink|buy.*dofollow/.test(blob)) return 'PAID_UNDISCLOSED_RANKING_LINK';
  if (/mass directory submission|profile farm/.test(blob)) return 'PROFILE_FARM';
  return EXCLUDED_METHODS.find((method) => blob.includes(method.toLowerCase().replaceAll('_', ' '))) || null;
}
