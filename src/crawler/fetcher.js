// src/crawler/fetcher.js
// Cached HTTP fetcher. Uses global fetch with manual redirect following,
// a disk cache under data/cache/http/ with ETag / Last-Modified revalidation,
// and an optional low-level TLS probe. NEVER throws — errors are returned
// in the `error` field with status 0.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';

const CACHE_DIR = path.resolve(process.cwd(), 'data', 'cache', 'http');
const FRESH_MS = 15 * 60 * 1000; // reuse validator-less entries younger than 15 minutes
const MAX_REDIRECTS = 10;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (compatible; LocalPackAuditor/1.0; SEO audit; +http://localhost:4700)';

export function hashContent(s) {
  return createHash('sha256')
    .update(String(s == null ? '' : s))
    .digest('hex');
}

export function clearHttpCache() {
  try {
    fs.rmSync(CACHE_DIR, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

function cacheKey(method, url, userAgent) {
  return hashContent(`${method}\n${url}\n${userAgent}`);
}

function cachePath(key) {
  return path.join(CACHE_DIR, `${key}.json`);
}

function readCacheEntry(key) {
  try {
    const raw = fs.readFileSync(cachePath(key), 'utf8');
    const entry = JSON.parse(raw);
    if (entry && typeof entry === 'object') return entry;
  } catch {
    /* miss */
  }
  return null;
}

function writeCacheEntry(key, entry) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const p = cachePath(key);
    const tmp = `${p}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`;
    fs.writeFileSync(tmp, JSON.stringify(entry));
    fs.renameSync(tmp, p);
  } catch {
    /* cache write failures are non-fatal */
  }
}

function lowercaseKeys(obj) {
  const out = {};
  if (obj && typeof obj === 'object') {
    for (const k of Object.keys(obj)) out[String(k).toLowerCase()] = obj[k];
  }
  return out;
}

function headersToObject(fetchHeaders) {
  const out = {};
  try {
    fetchHeaders.forEach((value, name) => {
      out[String(name).toLowerCase()] = value;
    });
  } catch {
    /* ignore */
  }
  return out;
}

async function readBodyWithCap(res, maxBytes) {
  let truncated = false;
  if (!res.body) {
    let buf;
    try {
      buf = Buffer.from(await res.arrayBuffer());
    } catch {
      buf = Buffer.alloc(0);
    }
    if (buf.length > maxBytes) {
      buf = buf.subarray(0, maxBytes);
      truncated = true;
    }
    return { buf, truncated };
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
    total += value.byteLength;
    if (total >= maxBytes) {
      if (total > maxBytes) truncated = true;
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      break;
    }
  }
  let buf = Buffer.concat(chunks);
  if (buf.length > maxBytes) {
    buf = buf.subarray(0, maxBytes);
    truncated = true;
  }
  return { buf, truncated };
}

/**
 * Low-level TLS probe of host:443. Never rejects — resolves
 * {protocol, validTo} or null.
 */
export function getTlsInfo(hostname, timeoutMs = 5000) {
  return new Promise((resolve) => {
    let settled = false;
    let socket = null;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      try {
        if (socket) socket.destroy();
      } catch {
        /* ignore */
      }
      resolve(value);
    };
    try {
      socket = tls.connect({
        host: hostname,
        port: 443,
        servername: hostname,
        rejectUnauthorized: false,
        timeout: timeoutMs,
      });
      socket.on('secureConnect', () => {
        try {
          const cert = socket.getPeerCertificate();
          let validTo = null;
          if (cert && cert.valid_to) {
            const d = new Date(cert.valid_to);
            validTo = Number.isNaN(d.getTime()) ? String(cert.valid_to) : d.toISOString();
          }
          finish({
            protocol: typeof socket.getProtocol === 'function' ? socket.getProtocol() : null,
            validTo,
          });
        } catch {
          finish(null);
        }
      });
      socket.on('timeout', () => finish(null));
      socket.on('error', () => finish(null));
      const guard = setTimeout(() => finish(null), timeoutMs + 500);
      if (typeof guard.unref === 'function') guard.unref();
    } catch {
      finish(null);
    }
  });
}

function entryToResult(entry, { fromCache, tlsInfo }) {
  const body = entry.body == null ? null : entry.body;
  return {
    url: entry.url,
    finalUrl: entry.finalUrl || entry.url,
    status: typeof entry.status === 'number' ? entry.status : 0,
    headers: entry.headers || {},
    body,
    redirectChain: Array.isArray(entry.redirectChain) ? entry.redirectChain : [],
    fromCache: !!fromCache,
    fetchedAt: entry.fetchedAt || new Date().toISOString(),
    bytes: typeof entry.bytes === 'number' ? entry.bytes : body ? Buffer.byteLength(body) : 0,
    error: null,
    tlsInfo: tlsInfo || null,
    truncated: !!entry.truncated,
    contentHash: entry.contentHash || null,
  };
}

function errorResult(url, message, tlsInfo, redirectChain = []) {
  return {
    url,
    finalUrl: url,
    status: 0,
    headers: {},
    body: null,
    redirectChain,
    fromCache: false,
    fetchedAt: new Date().toISOString(),
    bytes: 0,
    error: String(message),
    tlsInfo: tlsInfo || null,
    truncated: false,
    contentHash: null,
  };
}

/**
 * Fetch a URL with disk caching, conditional revalidation and manual
 * redirect following (max 10 hops). Never throws.
 */
export async function fetchUrl(
  url,
  {
    method = 'GET',
    headers = {},
    userAgent,
    timeoutMs = 20000,
    cache = true,
    maxBytes = 5_000_000,
    wantTls = false,
  } = {}
) {
  const ua = userAgent || DEFAULT_USER_AGENT;
  const meth = String(method || 'GET').toUpperCase();

  let parsedUrl = null;
  try {
    parsedUrl = new URL(url);
  } catch {
    parsedUrl = null;
  }
  if (!parsedUrl || (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:')) {
    return errorResult(String(url), `Unsupported or invalid URL: ${url}`, null);
  }

  let tlsInfo = null;
  if (wantTls && parsedUrl.protocol === 'https:') {
    try {
      tlsInfo = await getTlsInfo(parsedUrl.hostname);
    } catch {
      tlsInfo = null;
    }
  }

  const key = cacheKey(meth, url, ua);
  const cached = cache ? readCacheEntry(key) : null;

  // Fresh-enough entry without validators → reuse without a network trip.
  if (cached && !cached.etag && !cached.lastModified) {
    const age = Date.now() - Date.parse(cached.fetchedAt || '');
    if (Number.isFinite(age) && age >= 0 && age < FRESH_MS) {
      return entryToResult(cached, { fromCache: true, tlsInfo });
    }
  }

  const condHeaders = {};
  if (cached) {
    if (cached.etag) condHeaders['if-none-match'] = cached.etag;
    if (cached.lastModified) condHeaders['if-modified-since'] = cached.lastModified;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
  const redirectChain = [];
  try {
    let currentUrl = url;
    let currentMethod = meth;
    let res = null;
    let redirectError = null;

    for (;;) {
      const reqHeaders = {
        'user-agent': ua,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en',
        ...(redirectChain.length === 0 ? condHeaders : {}),
        ...lowercaseKeys(headers),
      };
      res = await fetch(currentUrl, {
        method: currentMethod,
        headers: reqHeaders,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (!REDIRECT_STATUSES.has(res.status)) break;
      const location = res.headers.get('location');
      if (!location) break; // 3xx without Location — treat as final
      if (redirectChain.length >= MAX_REDIRECTS) {
        redirectError = `Redirect limit (${MAX_REDIRECTS}) exceeded`;
        break;
      }
      redirectChain.push({ url: currentUrl, status: res.status, location });
      try {
        if (res.body) await res.body.cancel();
      } catch {
        /* ignore */
      }
      let nextUrl = null;
      try {
        nextUrl = new URL(location, currentUrl).href;
      } catch {
        nextUrl = null;
      }
      if (!nextUrl) {
        redirectError = `Invalid redirect location: ${location}`;
        break;
      }
      currentUrl = nextUrl;
      if (res.status === 303) currentMethod = 'GET';
    }

    // Revalidation hit: refresh fetchedAt and return cached content.
    if (cached && res && res.status === 304) {
      try {
        if (res.body) await res.body.cancel();
      } catch {
        /* ignore */
      }
      const refreshed = { ...cached, fetchedAt: new Date().toISOString() };
      if (cache) writeCacheEntry(key, refreshed);
      return entryToResult(refreshed, { fromCache: true, tlsInfo });
    }

    let buf = Buffer.alloc(0);
    let truncated = false;
    if (currentMethod !== 'HEAD') {
      const read = await readBodyWithCap(res, maxBytes);
      buf = read.buf;
      truncated = read.truncated;
    } else {
      try {
        if (res.body) await res.body.cancel();
      } catch {
        /* ignore */
      }
    }

    const respHeaders = headersToObject(res.headers);
    const body = currentMethod === 'HEAD' ? null : buf.toString('utf8');
    const entry = {
      url,
      finalUrl: currentUrl,
      status: res.status,
      headers: respHeaders,
      body,
      etag: respHeaders.etag || null,
      lastModified: respHeaders['last-modified'] || null,
      fetchedAt: new Date().toISOString(),
      contentHash: body == null ? null : hashContent(body),
      redirectChain,
      truncated,
      bytes: buf.length,
    };
    if (cache) writeCacheEntry(key, entry);
    const result = entryToResult(entry, { fromCache: false, tlsInfo });
    result.error = redirectError;
    return result;
  } catch (err) {
    // Network failure during (re)fetch: fall back to any cached entry.
    if (cached) return entryToResult(cached, { fromCache: true, tlsInfo });
    const message =
      err && err.name === 'AbortError'
        ? `Timeout after ${timeoutMs}ms`
        : String((err && err.message) || err);
    return errorResult(url, message, tlsInfo, redirectChain);
  } finally {
    clearTimeout(timer);
  }
}
