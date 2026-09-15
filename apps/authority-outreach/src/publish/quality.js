const SECRET_RE = /(api[_-]?key|secret|password|bearer\s+[a-z0-9._-]+|otp|one[-\s]?time\s+code)/i;
const PII_RE = /(passport|cpr\b|civil id|national id|customer correspondence|invoice\s+#)/i;
const FABRICATED_RE = /(guaranteed ranking|#1 in google|we helped 10,000 clients|case study: unnamed)/i;

export function hardChecks({ permission, projectId, expectedProjectId, destination, payload, budget, duplicate, secretsText }) {
  const failures = [];
  if (!permission?.allowed) failures.push({ code: 'PERMISSION', detail: permission?.reason || 'missing' });
  if (projectId && expectedProjectId && projectId !== expectedProjectId) failures.push({ code: 'PROJECT_MISMATCH' });
  if (!destination) failures.push({ code: 'DESTINATION_MISSING' });
  if (!payload?.title || !payload?.body_html) failures.push({ code: 'PAYLOAD_INCOMPLETE' });
  if (SECRET_RE.test(secretsText || '') || PII_RE.test(secretsText || '')) failures.push({ code: 'SECRET_OR_PII' });
  if (budget && budget.reserved === false) failures.push({ code: 'BUDGET', detail: budget.reason });
  if (duplicate) failures.push({ code: 'DUPLICATE' });
  if (payload?.canonical_link) {
    try {
      const host = new URL(payload.canonical_link).hostname.replace(/^www\./, '');
      if (!['setupinbahrain.com', 'setupinoman.com'].includes(host) && payload.relationship_class === 'OWNED_CONTENT') {
        failures.push({ code: 'OWNED_LINK_HOST' });
      }
    } catch {
      failures.push({ code: 'INVALID_LINK' });
    }
  }
  return { ok: failures.length === 0, failures, kind: 'hard' };
}

export function editorialChecks({ bodyText = '', audienceRelevant = true, factsSupported = true, repetitive = false }) {
  const holds = [];
  if (!audienceRelevant) holds.push({ code: 'AUDIENCE', action: 'HOLD_FOR_EDITOR' });
  if (!factsSupported) holds.push({ code: 'UNSUPPORTED_CONCLUSION', action: 'HOLD_FOR_EVIDENCE' });
  if (repetitive) holds.push({ code: 'EXCESSIVE_REPETITION', action: 'DO_NOTHING' });
  if (FABRICATED_RE.test(bodyText)) holds.push({ code: 'FABRICATED_CLAIM', action: 'HOLD_FOR_EVIDENCE' });
  if (bodyText.length > 0 && bodyText.length < 40) holds.push({ code: 'NO_READER_VALUE', action: 'HOLD_FOR_EDITOR' });
  return { ok: holds.length === 0, holds, kind: 'editorial', note: 'A second model is not a correctness guarantee.' };
}
