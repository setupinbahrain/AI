export function classifyHost(host) {
  const h = String(host || '').replace(/^www\./, '').toLowerCase();
  if (['setupinbahrain.com', 'setupinoman.com'].includes(h)) return 'owned';
  if (
    ['tamkeen.bh', 'bahrain.bh', 'moic.gov.bh', 'investoman.om', 'oman.om', 'gov.om', 'bcci.bh', 'chamberofcommerce.om'].includes(h)
    || h.endsWith('.gov.bh')
    || h.endsWith('.gov.om')
  ) {
    return 'institutional';
  }
  if (['bahrainbusinesshub.com'].includes(h)) return 'commercial_competitor';
  return 'unknown';
}

export function publicationStates() {
  return ['DRAFT', 'POLICY_ELIGIBLE', 'QUEUED', 'SUBMITTED', 'PENDING_MODERATION', 'PUBLISHED_UNVERIFIED', 'VERIFIED_LIVE', 'CORRECTION_REQUIRED', 'RESULT_UNKNOWN', 'FAILED', 'REMOVED'];
}
