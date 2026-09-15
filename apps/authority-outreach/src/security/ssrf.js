const BLOCKED_HOSTS = new Set([
  'localhost',
  'metadata.google.internal',
  'instance-data',
]);

function isPrivateIp(hostname) {
  if (hostname === '::1') return true;
  const m = hostname.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function assertSafeExternalUrl(raw, { allowLoopback = false, allowlistHosts = [] } = {}) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('INVALID_URL');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('URL_SCHEME_DENIED');
  const host = url.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host)) throw new Error('HOST_DENIED');
  if (host.endsWith('.internal') || host.endsWith('.local')) throw new Error('HOST_DENIED');
  const listed = allowlistHosts.map((h) => h.toLowerCase());
  if (listed.includes(host) || listed.includes(host.replace(/^www\./, ''))) return url;
  if (isPrivateIp(host) && !allowLoopback) throw new Error('PRIVATE_NETWORK_DENIED');
  if (isPrivateIp(host) && allowLoopback) return url;
  return url;
}

export async function fetchSafe(raw, { timeoutMs = 8000, allowLoopback = false, allowlistHosts = [], maxBytes = 750_000 } = {}) {
  const url = assertSafeExternalUrl(raw, { allowLoopback, allowlistHosts });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'user-agent': 'SetupAuthorityOutreachBot/1.0 (+research; not a ranking crawler)' },
    });
    const location = response.headers.get('location');
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      const next = new URL(location, url);
      assertSafeExternalUrl(next, { allowLoopback, allowlistHosts });
      return fetchSafe(next.toString(), { timeoutMs, allowLoopback, allowlistHosts, maxBytes });
    }
    const length = Number(response.headers.get('content-length') || 0);
    if (length > maxBytes) throw new Error('RESPONSE_TOO_LARGE');
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('RESPONSE_TOO_LARGE');
    return { url: url.toString(), status: response.status, headers: Object.fromEntries(response.headers), body: buf.toString('utf8') };
  } finally {
    clearTimeout(timer);
  }
}
