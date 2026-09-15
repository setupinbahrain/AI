export const PUBLISH_DECISIONS = [
  'PUBLISH_NEW',
  'UPDATE_EXISTING',
  'CREATE_PLATFORM_ADAPTATION',
  'SUBMIT_FOR_EDITORIAL_REVIEW',
  'HOLD_FOR_EVIDENCE',
  'DO_NOTHING',
];

export function decidePublishAction({
  destinationKind,
  existingPublication,
  factsChanged = false,
  audienceNeedsDifferentExplanation = false,
  informationCurrent = true,
  unansweredNeed = true,
  strongExistingPage = false,
} = {}) {
  if (!informationCurrent) return { decision: 'HOLD_FOR_EVIDENCE', reason: 'facts_not_current' };
  if (destinationKind === 'static_website') {
    return { decision: 'DO_NOTHING', reason: 'static_sites_have_no_authorized_write_api' };
  }
  if (destinationKind === 'independent_editorial' || destinationKind === 'partner') {
    return { decision: 'SUBMIT_FOR_EDITORIAL_REVIEW', reason: 'no_automatic_write_path' };
  }
  if (destinationKind === 'social') {
    if (!unansweredNeed) return { decision: 'DO_NOTHING', reason: 'no_new_reader_need' };
    return { decision: existingPublication ? 'UPDATE_EXISTING' : 'CREATE_PLATFORM_ADAPTATION', reason: 'native_social_adaptation' };
  }
  if (strongExistingPage && !factsChanged && !audienceNeedsDifferentExplanation) {
    return { decision: 'DO_NOTHING', reason: 'canonical_page_already_answers' };
  }
  if (existingPublication && factsChanged) return { decision: 'UPDATE_EXISTING', reason: 'facts_changed' };
  if (existingPublication && ['VERIFIED_LIVE', 'PUBLISHED_UNVERIFIED'].includes(existingPublication.status) && !factsChanged) {
    return { decision: 'DO_NOTHING', reason: 'already_published_current' };
  }
  if (destinationKind === 'noticeboard' && unansweredNeed) return { decision: 'PUBLISH_NEW', reason: 'owned_noticeboard' };
  return { decision: 'HOLD_FOR_EVIDENCE', reason: 'insufficient' };
}

export function nativeAdaptation({ destinationKind, asset, brand, test = true }) {
  if (destinationKind === 'noticeboard') {
    const disclosure = test
      ? 'TEST owned notice. Not an independent editorial placement and not an earned backlink.'
      : 'Owned notice published by Setup. This is our own resource index, not a third-party endorsement.';
    const title = `${asset.title}`;
    const body = [
      `<p class="disclosure">${disclosure}</p>`,
      `<h1>${escapeHtml(asset.title)}</h1>`,
      `<p>${escapeHtml(asset.reader_need || 'Current public company-formation information for this market.')}</p>`,
      `<p>Maintained resource: <a href="${asset.canonical_url}">${escapeHtml(asset.title)}</a></p>`,
      `<p>${escapeHtml(brand || 'Setup')} publishes this notice so readers can reach the live canonical page. Fees, eligibility, and legal-entity names are only those on that page.</p>`,
    ].join('\n');
    return { adaptation: 'noticeboard_short', title, body_html: wrapHtml(title, body, test), canonical_link: asset.canonical_url };
  }
  if (destinationKind === 'social') {
    return {
      adaptation: 'social_insight',
      title: asset.title,
      body_html: `<p>${escapeHtml(asset.reader_need || asset.title)} — ${asset.canonical_url}</p>`,
      canonical_link: asset.canonical_url,
    };
  }
  return {
    adaptation: 'website_guide',
    title: asset.title,
    body_html: `<p>Use the live canonical page rather than spinning a duplicate: <a href="${asset.canonical_url}">${escapeHtml(asset.title)}</a></p>`,
    canonical_link: asset.canonical_url,
  };
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function wrapHtml(title, body, test) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>${test ? 'TEST: ' : ''}${escapeHtml(title)}</title>
</head>
<body>
${body}
<p class="meta">Relationship: ${test ? 'TEST / OWNED_CONTENT' : 'OWNED_CONTENT'}. Indexing is unknown.</p>
</body>
</html>`;
}
