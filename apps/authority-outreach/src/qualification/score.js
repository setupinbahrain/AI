import { CLUSTERS } from '../constants.js';
import { updateOpportunity, excludedMethodHit } from '../discovery/engine.js';

function clamp(n) {
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function qualifyOpportunity(opportunity, { pageText = '', pageTitle = '', ourHost = '' } = {}) {
  const excluded = excludedMethodHit(`${opportunity.source_url} ${pageTitle} ${pageText} ${opportunity.acquisition_reason}`);
  if (excluded) {
    const result = {
      status: 'NOT_ELIGIBLE',
      priority: 'REJECT',
      risk: 'HIGH',
      evidence_confidence: 'HIGH',
      automation_eligibility: 'denied',
      strategic_value: 0,
      value_components: { excluded_method: excluded },
      qualification: { rejected: true, reason: excluded },
      next_action: 'close_as_not_eligible',
    };
    return updateOpportunity(opportunity.id, result);
  }

  const text = `${pageTitle}\n${pageText}`.toLowerCase();
  const topicHits = ['company formation', 'business setup', 'visa', 'bank account', 'commercial registration', 'mainland']
    .filter((term) => text.includes(term)).length;
  const citesCompetitor = /competitor|hub|formation|setup/.test(text);
  const hasNofollowPitch = /rel=["']nofollow/.test(pageText);
  const paidLook = /sponsored post|write for us paid|buy a link/.test(text);

  if (paidLook) {
    return updateOpportunity(opportunity.id, {
      status: 'NOT_ELIGIBLE',
      priority: 'REJECT',
      risk: 'HIGH',
      evidence_confidence: 'HIGH',
      automation_eligibility: 'denied',
      strategic_value: 0,
      value_components: { paid_editorial_looking: true },
      qualification: { rejected: true, reason: 'paid_editorial_looking' },
      next_action: 'do_not_pitch',
    });
  }

  const topic = Math.min(35, topicHits * 12 + (opportunity.cluster === CLUSTERS.RECLAMATION ? 8 : 0));
  const page = citesCompetitor ? 20 : 8;
  const editorial = /resource|guide|directory|chamber/.test(text) ? 18 : 10;
  const audience = opportunity.project_id === 'proj_oman' && /oman/.test(text) ? 15 : opportunity.project_id === 'proj_bahrain' && /bahrain/.test(text) ? 15 : 8;
  const referral = /partner|enquire|contact/.test(text) ? 8 : 4;
  const independence = paidLook ? 0 : 10;
  const strategic = clamp(topic + page + editorial + audience + referral + independence);

  const confidence = pageText.length > 400 ? 'HIGH' : pageText.length > 80 ? 'MEDIUM' : 'LOW';
  const risk = hasNofollowPitch ? 'LOW' : 'MEDIUM';

  return updateOpportunity(opportunity.id, {
    status: strategic >= 35 ? 'ELIGIBLE' : 'NOT_ELIGIBLE',
    priority: strategic >= 70 ? 'NOW' : strategic >= 45 ? 'NEXT' : strategic >= 35 ? 'LATER' : 'REJECT',
    risk,
    evidence_confidence: confidence,
    automation_eligibility: 'policy-dependent',
    strategic_value: strategic,
    value_components: {
      topic_relevance: topic,
      page_relevance: page,
      editorial_credibility: editorial,
      audience_fit: audience,
      referral_potential: referral,
      independence,
      note: 'Vendor DR/DA is not used as an automatic reward. Nofollow is not a reject.',
      nofollow_ok: true,
      our_host: ourHost,
    },
    effort: { staff_hours: '0.5-2', cost_range_usd: '0-40 research only' },
    qualification: {
      why_they_cite: 'Page already references a similar company-formation resource.',
      reader_need: 'Readers comparing formation options in the same market.',
      our_contribution: 'Maintained official-service pages with current approved facts.',
      publication_control: 'publisher',
      relationship: opportunity.relationship_class,
    },
    next_action: strategic >= 35 ? 'match_asset' : 'reject',
  });
}
