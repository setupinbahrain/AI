import { all, audit, run } from '../db.js';
import { newId, nowIso } from '../util.js';

const PAUSE_PATTERNS = [
  { re: /captcha|recaptcha/i, reason: 'CAPTCHA' },
  { re: /terms of (service|use)|privacy policy.*accept/i, reason: 'CONTRACTUAL_ACCEPTANCE' },
  { re: /payment|invoice|credit card/i, reason: 'PAYMENT' },
  { re: /passport|identity document|kyc|utility bill/i, reason: 'IDENTITY_DOCUMENTATION' },
  { re: /recover(y)? (email|phone)|2fa settings|security settings/i, reason: 'SECURITY_SETTING_CHANGE' },
];

function hostsOf(urls = []) {
  return urls.map((raw) => {
    try { return new URL(raw).hostname.replace(/^www\./, ''); } catch { return null; }
  }).filter(Boolean);
}

export function ingestActivationMessage({
  expectedRecipient,
  actualRecipient,
  expectedPlatform,
  platform,
  providerAuthenticated = false,
  correlationId,
  initiatedTransactionId,
  receivedAt,
  expiresAt,
  links = [],
  body = '',
  accountId = null,
} = {}) {
  const failures = [];
  if (!expectedRecipient || actualRecipient !== expectedRecipient) failures.push('RECIPIENT_MISMATCH');
  if (!expectedPlatform || platform !== expectedPlatform) failures.push('PLATFORM_MISMATCH');
  if (!providerAuthenticated) failures.push('PROVIDER_AUTH_UNVERIFIED');
  if (!correlationId || correlationId !== initiatedTransactionId) failures.push('TRANSACTION_CORRELATION_FAILED');
  if (receivedAt && Date.parse(receivedAt) > Date.now() + 300000) failures.push('MESSAGE_TIME_INVALID');
  if (expiresAt && Date.parse(expiresAt) < Date.now()) failures.push('EXPIRED');

  const linkHosts = hostsOf(links);
  const expectedHosts = {
    postly: ['postly.ai', 'postly.app'],
    facebook: ['facebook.com', 'fb.com'],
    linkedin: ['linkedin.com'],
    google: ['google.com', 'business.google.com'],
  }[expectedPlatform] || [];
  const unexpected = linkHosts.filter((host) => expectedHosts.length && !expectedHosts.some((ok) => host === ok || host.endsWith(`.${ok}`)));
  if (unexpected.length) failures.push('UNEXPECTED_DOMAIN');

  let pauseReason = unexpected.length ? 'UNEXPECTED_DOMAIN' : null;
  for (const item of PAUSE_PATTERNS) {
    if (item.re.test(body)) {
      pauseReason = item.reason;
      failures.push(item.reason);
    }
  }

  const status = failures.length ? (pauseReason ? 'PAUSED' : 'REJECTED') : 'CORRELATED';
  run(
    `INSERT INTO mailbox_events (id, platform, account_id, expected_recipient, correlation_id, status, expires_at, redacted_note, pause_reason, link_hosts_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId('mbox'),
      platform || 'unknown',
      accountId,
      expectedRecipient || null,
      correlationId || null,
      status,
      expiresAt || null,
      `failures=${failures.join(',') || 'none'}; otp_stored=false; body_stored=false`,
      pauseReason,
      JSON.stringify(linkHosts),
      nowIso(),
    ],
  );
  audit({
    actor: 'mailbox',
    action: 'ACTIVATION_MAIL_INGEST',
    details: { status, platform, failures, otpStored: false, linksFollowed: false },
  });
  return {
    status,
    failures,
    pauseReason,
    followLinks: false,
    storeOtp: false,
    token: null,
    note: 'OTP and activation tokens are not stored, logged in full, or sent to models. A From address match is not sufficient.',
  };
}

export function listMailboxEvents() {
  return all('SELECT * FROM mailbox_events ORDER BY created_at DESC');
}
