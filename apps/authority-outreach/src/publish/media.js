import fs from 'node:fs';

export function validateMedia({ src = null, alt = '', generatedPeopleAsClients = false } = {}) {
  if (generatedPeopleAsClients) {
    return { ok: false, reason: 'GENERATED_PEOPLE_AS_CLIENTS' };
  }
  if (!src) return { ok: true, used: false, note: 'Text-only is allowed. Do not invent a logo.' };
  if (/^https?:\/\/example\.invalid/i.test(src)) return { ok: false, reason: 'BROKEN_IMAGE_REF' };
  if (src.startsWith('file:') || src.startsWith('/etc/')) return { ok: false, reason: 'PRIVATE_ASSET' };
  if (!alt) return { ok: false, reason: 'ALT_TEXT_REQUIRED' };
  if (fs.existsSync(src)) {
    const stat = fs.statSync(src);
    if (stat.size < 32) return { ok: false, reason: 'IMAGE_TOO_SMALL' };
  }
  return { ok: true, used: true };
}
