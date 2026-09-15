import { excludedMethodHit, updateOpportunity } from '../discovery/engine.js';
import { classifyHost } from '../publish/hosts.js';

function clamp(n) {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function citedFromRetrieval(retrieved = {}, fallbackDomains = []) {
  const fromLinks = (retrieved.links || []).map((link) => {
    try {
      return { host: new URL(link.href, retrieved.baseUrl || 'https://example.test').hostname.replace(/^www\./, ''), via: 'hyperlink' };
    } catch {
      return null;
    }
  }).filter(Boolean);
  const fromList = fallbackDomains.map((host) => ({ host: String(host).replace(/^www\./, ''), via: 'declared' }));
  return [...fromLinks, ...fromList].map((row) => ({ ...row, class: classifyHost(row.host) }));
}

export function qualifyOpportunity(opportunity, {
  pageText = '',
  pageTitle = '',
  ourHost = '',
  retrieved = null,
  citedDomains = [],
  publicationMethod = null,
  destination = null,
  permissionRecord = null,
  owner = opportunity.owner || 'researcher',
} = {}) {
  const excluded = excludedMethodHit(`${opportunity.source_url} ${pageTitle} ${pageText} ${opportunity.acquisition_reason}`);
  if (excluded) {
    return updateOpportunity(opportunity.id, {
      status: 'NOT_ELIGIBLE', priority: 'REJECT', risk: 'HIGH', evidence_confidence: 'HIGH',
      automation_eligibility: 'denied', strategic_value: 0,
      value_components: { excluded_method: excluded },
      qualification: { rejected: true, reason: excluded }, next_action: 'close_as_not_eligible',
    });
  }

  const text = `${pageTitle}\n${pageText}`.toLowerCase();
  if (/sponsored post|write for us paid|buy a link/.test(text)) {
    return updateOpportunity(opportunity.id, {
      status: 'NOT_ELIGIBLE', priority: 'REJECT', risk: 'HIGH', evidence_confidence: 'HIGH',
      automation_eligibility: 'denied', strategic_value: 0,
      value_components: { paid_editorial_looking: true },
      qualification: { rejected: true, reason: 'paid_editorial_looking' }, next_action: 'do_not_pitch',
    });
  }

  const citations = citedFromRetrieval(retrieved || {}, citedDomains);
  const commercialCite = citations.find((row) => row.class === 'commercial_competitor' && row.via === 'hyperlink');
  const institutionalCite = citations.find((row) => row.class === 'institutional');
  const wordSetupIsNotCitation = /\bsetup\b/.test(text) && !commercialCite;

  const retrievedOk = retrieved && Number(retrieved.status) === 200;
  let confidence = 'LOW';
  if (retrievedOk && commercialCite) confidence = 'HIGH';
  else if (retrievedOk && citations.some((row) => row.via === 'hyperlink')) confidence = 'MEDIUM';
  else if (retrievedOk) confidence = 'MEDIUM';
  if (!retrievedOk) confidence = 'LOW';

  const topicHits = ['company formation', 'business setup', 'visa', 'bank account', 'commercial registration', 'mainland']
    .filter((term) => text.includes(term)).length;
  const topic = Math.min(30, topicHits * 10);
  const page = commercialCite ? 22 : (retrievedOk ? 8 : 2);
  const chamberWord = /\bchamber\b/.test(text);
  const editorial = institutionalCite ? 16 : (opportunity.relationship_class === 'independent_editorial' && retrievedOk ? 10 : 4);
  const audience = opportunity.project_id === 'proj_oman' && /oman/.test(text) ? 12 : opportunity.project_id === 'proj_bahrain' && /bahrain/.test(text) ? 12 : 4;
  const referral = /partner|enquire|contact/.test(text) ? 6 : 2;
  const independence = 8;
  const strategic = clamp(topic + page + editorial + audience + referral + independence);

  const autoPublishReady = Boolean(destination && publicationMethod && permissionRecord && owner && retrievedOk);
  const relationship = institutionalCite && !commercialCite ? 'institutional_source' : (commercialCite ? 'commercial_competitor_citation' : opportunity.relationship_class);

  return updateOpportunity(opportunity.id, {
    status: strategic >= 28 ? 'ELIGIBLE' : 'NOT_ELIGIBLE',
    priority: strategic >= 70 ? 'NOW' : strategic >= 45 ? 'NEXT' : strategic >= 28 ? 'LATER' : 'REJECT',
    risk: 'MEDIUM',
    evidence_confidence: confidence,
    automation_eligibility: autoPublishReady ? 'policy-dependent' : 'research-only',
    strategic_value: strategic,
    value_components: {
      topic_relevance: topic,
      page_relevance: page,
      editorial_credibility: editorial,
      audience_fit: audience,
      referral_potential: referral,
      independence,
      chamber_word_ignored: chamberWord,
      setup_word_is_not_competitor_citation: wordSetupIsNotCitation,
      cited: citations,
      note: 'Score is not publication permission. Institutional hosts are not commercial agencies.',
      nofollow_ok: true,
      our_host: ourHost,
    },
    effort: { staff_hours: '0.5-2', cost_range_usd: '0-40 research only' },
    qualification: {
      destination: destination || opportunity.target_page || null,
      audience: retrievedOk ? 'page_retrieved' : 'unverified',
      publication_method: publicationMethod || 'unknown',
      permission: permissionRecord || 'missing',
      owner,
      why_they_cite: commercialCite ? `Hyperlink to ${commercialCite.host}` : (institutionalCite ? `Institutional reference ${institutionalCite.host}` : 'Not established from retrieval'),
      reader_need: topicHits ? 'Company-formation comparison' : 'Unclear until retrieval',
      relationship,
    },
    next_action: strategic >= 28 ? 'match_asset' : 'reject',
  });
}
