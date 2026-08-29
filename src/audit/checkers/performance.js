// src/audit/checkers/performance.js
// Performance / Core Web Vitals checkers (ids 44-58, 220, 288, 594, 632-634).
//
// Three data tiers, in order of preference:
//   1. FIELD  — CrUX p75 via the PageSpeed Insights API (needs ctx.options.psiApiKey).
//               Called for at most 3 URLs per audit: homepage + one location page
//               + one deep template page. All calls go through fetchUrl with the
//               disk cache ON, so repeat audits are free.
//   2. LAB    — local Playwright/Chromium measurement (mobile viewport, injected
//               PerformanceObserver). Only used when tier 1 gave nothing for a
//               URL. Results cached in data/cache/lab/. Degrades cleanly when
//               Chromium is missing. Lab numbers are NEVER presented as field data.
//   3. STATIC — signals derivable from the CrawlResult alone (always available).
//
// Export shape: export const checkers = { [id]: async (ctx) => CheckResult|CheckResult[] }
// ctx = { crawl, registryEntry, options, helpers: {pages, homepage, norm, sameSite}, results }

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fetchUrl } from '../../crawler/fetcher.js';
import { isRenderAvailable, findChromiumExecutable } from '../../crawler/render.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const KB = 1024;
const AFFECTED_CAP = 50;

const LCP_MS = 2500;
const INP_MS = 200;
const CLS_MAX = 0.1;
const TTFB_MS = 800;
const THIRD_PARTY_BUDGET_BYTES = 150 * KB;
const BIG_IMAGE_BYTES = 200 * KB;

const PSI_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const PSI_TIMEOUT_MS = 40000;
const PSI_MAX_BYTES = 12_000_000;
const PSI_URL_BUDGET = 3; // homepage + one location page + one deep template page

const LAB_CAP_MS = 20000;
const LAB_URL_BUDGET = 3;

const LAB_DISCLAIMER =
  'lab approximation — field data is the ranking signal; add a PSI API key in Settings';

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/120.0.0.0 Mobile Safari/537.36';

const LOC_PATH_RE =
  /(^|\/)(locations?|branch(es)?|stores?|offices?|areas?|service-areas?|our-locations?|cities|clinics?|showrooms?|centers?|centres?)(\/|$)/i;

const CALL_TRACKING_RE =
  /(callrail|calltrk\.|calltrackingmetrics|tctm\.co|invoca|marchex|whatconverts|callsource|ringba|nimbata|callscaler|retreaver|dialogtech|phonewagon|calltracking)/i;

// ---------------------------------------------------------------------------
// Small shared helpers (defensive: every crawl field may be missing)
// ---------------------------------------------------------------------------

function R(status, evidence, affected = [], metrics = null) {
  return {
    status,
    evidence: String(evidence == null ? '' : evidence),
    affected: (Array.isArray(affected) ? affected : []).slice(0, AFFECTED_CAP),
    metrics: metrics && typeof metrics === 'object' ? metrics : null,
  };
}

function sha256(s) {
  return createHash('sha256').update(String(s)).digest('hex');
}

function htmlPages(ctx) {
  if (ctx && ctx.helpers && Array.isArray(ctx.helpers.pages)) return ctx.helpers.pages.filter(Boolean);
  const c = (ctx && ctx.crawl) || {};
  return (Array.isArray(c.pages) ? c.pages : []).filter((p) => p && p.isHtml && p.doc);
}

function homepageOf(ctx) {
  if (ctx && ctx.helpers && ctx.helpers.homepage) return ctx.helpers.homepage;
  const pages = htmlPages(ctx);
  return pages[0] || null;
}

function sameSiteFn(ctx) {
  if (ctx && ctx.helpers && typeof ctx.helpers.sameSite === 'function') return ctx.helpers.sameSite;
  const c = (ctx && ctx.crawl) || {};
  let host = null;
  try {
    host = new URL(c.finalOrigin || c.origin || c.startUrl || '').hostname
      .toLowerCase()
      .replace(/^www\./, '');
  } catch {
    host = null;
  }
  return (url) => {
    try {
      const h = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
      return host !== null && (h === host || h.endsWith('.' + host));
    } catch {
      return false;
    }
  };
}

function absUrl(raw, baseUrl) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const u = new URL(raw, baseUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.href;
  } catch {
    return null;
  }
}

function segCount(pathname) {
  return String(pathname || '')
    .split('/')
    .filter(Boolean).length;
}

function n(v) {
  const x = typeof v === 'string' ? parseFloat(v) : v;
  return typeof x === 'number' && Number.isFinite(x) ? x : null;
}

function sec(ms) {
  const v = n(ms);
  return v == null ? '?' : `${(v / 1000).toFixed(2)}s`;
}

function ms(v) {
  const x = n(v);
  return x == null ? '?' : `${Math.round(x)}ms`;
}

function kb(bytes) {
  const v = n(bytes);
  return v == null ? '?' : `${Math.round(v / KB)}KB`;
}

function fname(url) {
  try {
    const p = new URL(url).pathname;
    return p.split('/').filter(Boolean).pop() || p;
  } catch {
    return String(url).slice(-40);
  }
}

// ---------------------------------------------------------------------------
// Per-audit state (memoization keyed by the crawl object, so PSI/lab work is
// done once per audit and shared by every checker in this file)
// ---------------------------------------------------------------------------

const STATE = new WeakMap();
const FALLBACK_KEY = {};

function getState(ctx) {
  const key = ctx && ctx.crawl && typeof ctx.crawl === 'object' ? ctx.crawl : FALLBACK_KEY;
  let st = STATE.get(key);
  if (!st) {
    st = {};
    STATE.set(key, st);
  }
  return st;
}

// ---------------------------------------------------------------------------
// URL slot selection: homepage + one location page + one deep template page
// ---------------------------------------------------------------------------

function docHasLocalBusiness(doc) {
  if (!doc || !Array.isArray(doc.jsonLd)) return false;
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 6) return false;
    if (Array.isArray(node)) return node.some((x) => walk(x, depth + 1));
    const type = node['@type'];
    const typeStr = Array.isArray(type) ? type.join(' ') : String(type || '');
    if (/business|dentist|attorney|plumber|hvac|store|restaurant|physician|electrician|clinic|salon|repair|insuranceagency|medical|automotive|legalservice/i.test(typeStr)) {
      return true;
    }
    if (node.address && node.telephone) return true;
    return Object.keys(node).some((k) => walk(node[k], depth + 1));
  };
  return doc.jsonLd.some((b) => b && b.parsed && walk(b.parsed, 0));
}

function findLocationPages(ctx) {
  const pages = htmlPages(ctx);
  const home = homepageOf(ctx);
  const scored = [];
  for (const p of pages) {
    if (!p || p === home || !p.url) continue;
    let u = null;
    try {
      u = new URL(p.url);
    } catch {
      continue;
    }
    const pathMatch = LOC_PATH_RE.test(u.pathname);
    const lb = docHasLocalBusiness(p.doc);
    if (!pathMatch && !lb) continue;
    // Prefer a concrete location page (/locations/austin) over the hub (/locations).
    const score = (pathMatch ? 2 : 0) + (lb ? 2 : 0) + Math.min(segCount(u.pathname), 3) * 0.6;
    scored.push({ p, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((x) => x.p);
}

function computeSlots(ctx) {
  const st = getState(ctx);
  if (st.slots) return st.slots;
  const pages = htmlPages(ctx);
  const home = homepageOf(ctx);
  const location = findLocationPages(ctx)[0] || null;
  let deep = null;
  let best = -1;
  for (const p of pages) {
    if (!p || p === home || p === location || !p.url) continue;
    let segs = 0;
    try {
      segs = segCount(new URL(p.url).pathname);
    } catch {
      segs = 0;
    }
    const depth = n(p.depth) || 0;
    const score = depth * 10 + segs;
    if (score > best) {
      best = score;
      deep = p;
    }
  }
  st.slots = { home: home || null, location, deep };
  return st.slots;
}

// ---------------------------------------------------------------------------
// TIER 1 — field data via the PageSpeed Insights API
// ---------------------------------------------------------------------------

function metricsFromLoadingExperience(le) {
  if (!le || !le.metrics || typeof le.metrics !== 'object') return null;
  const get = (k) =>
    le.metrics[k] && typeof le.metrics[k].percentile === 'number' ? le.metrics[k].percentile : null;
  const clsX100 = get('CUMULATIVE_LAYOUT_SHIFT_SCORE');
  const out = {
    lcpMs: get('LARGEST_CONTENTFUL_PAINT_MS'),
    inpMs: get('INTERACTION_TO_NEXT_PAINT'),
    cls: clsX100 == null ? null : clsX100 / 100,
    ttfbMs: get('EXPERIMENTAL_TIME_TO_FIRST_BYTE'),
    overall: le.overall_category || null,
  };
  if (out.lcpMs == null && out.inpMs == null && out.cls == null && out.ttfbMs == null) return null;
  return out;
}

function parsePsiJson(json) {
  const out = { field: null, fieldSource: null, psiLab: null, psiPerfScore: null };
  if (!json || typeof json !== 'object') return out;
  const le = json.loadingExperience || null;
  const ole = json.originLoadingExperience || null;
  const leMetrics = metricsFromLoadingExperience(le);
  const oleMetrics = metricsFromLoadingExperience(ole);
  if (leMetrics && !(le && le.origin_fallback)) {
    out.field = leMetrics;
    out.fieldSource = 'URL-level';
  } else if (leMetrics || oleMetrics) {
    out.field = leMetrics || oleMetrics;
    out.fieldSource = 'origin-level (URL has too little CrUX traffic)';
  }
  const audits =
    json.lighthouseResult && json.lighthouseResult.audits ? json.lighthouseResult.audits : null;
  if (audits) {
    const num = (k) =>
      audits[k] && typeof audits[k].numericValue === 'number' ? audits[k].numericValue : null;
    const lab = {
      lcpMs: num('largest-contentful-paint'),
      cls: num('cumulative-layout-shift'),
      ttfbMs: num('server-response-time'),
      tbtMs: num('total-blocking-time'),
    };
    if (lab.lcpMs != null || lab.cls != null || lab.ttfbMs != null) out.psiLab = lab;
    try {
      const cat = json.lighthouseResult.categories && json.lighthouseResult.categories.performance;
      if (cat && typeof cat.score === 'number') out.psiPerfScore = Math.round(cat.score * 100);
    } catch {
      /* ignore */
    }
  }
  return out;
}

async function fetchPsiOne(url, apiKey) {
  const qs = new URLSearchParams({
    url,
    strategy: 'mobile',
    category: 'performance',
    key: apiKey,
  });
  const res = await fetchUrl(`${PSI_ENDPOINT}?${qs.toString()}`, {
    cache: true,
    timeoutMs: PSI_TIMEOUT_MS,
    maxBytes: PSI_MAX_BYTES,
  });
  if (!res || res.error || !res.body || res.status !== 200) {
    return {
      url,
      ok: false,
      error: res && res.error ? res.error : `PSI HTTP ${res ? res.status : '?'}`,
      field: null,
      fieldSource: null,
      psiLab: null,
      psiPerfScore: null,
    };
  }
  try {
    const parsed = parsePsiJson(JSON.parse(res.body));
    return { url, ok: true, error: null, ...parsed };
  } catch (err) {
    return {
      url,
      ok: false,
      error: `PSI response parse error: ${err && err.message ? err.message : err}`,
      field: null,
      fieldSource: null,
      psiLab: null,
      psiPerfScore: null,
    };
  }
}

// One PSI pass per audit: at most 3 URLs, fetched in parallel, memoized.
async function getPsiAll(ctx) {
  const st = getState(ctx);
  if (st.psiPromise) return st.psiPromise;
  st.psiPromise = (async () => {
    const apiKey =
      ctx && ctx.options && typeof ctx.options.psiApiKey === 'string' && ctx.options.psiApiKey.trim()
        ? ctx.options.psiApiKey.trim()
        : null;
    if (!apiKey) return { available: false, home: null, location: null, deep: null };
    const slots = computeSlots(ctx);
    const wanted = [];
    const seen = new Set();
    for (const name of ['home', 'location', 'deep']) {
      const p = slots[name];
      if (!p || !p.url || seen.has(p.url)) continue;
      seen.add(p.url);
      wanted.push({ name, url: p.url });
      if (wanted.length >= PSI_URL_BUDGET) break;
    }
    const results = await Promise.all(
      wanted.map((w) => fetchPsiOne(w.url, apiKey).catch((e) => ({ url: w.url, ok: false, error: String(e && e.message ? e.message : e), field: null, fieldSource: null, psiLab: null, psiPerfScore: null })))
    );
    const byUrl = new Map(results.map((r) => [r.url, r]));
    return {
      available: true,
      home: slots.home ? byUrl.get(slots.home.url) || null : null,
      location: slots.location ? byUrl.get(slots.location.url) || null : null,
      deep: slots.deep ? byUrl.get(slots.deep.url) || null : null,
    };
  })();
  return st.psiPromise;
}

// ---------------------------------------------------------------------------
// TIER 2 — lab approximation via Playwright (mobile viewport, 20s hard cap,
// disk-cached by sha256(url + page contentHash))
// ---------------------------------------------------------------------------

function labCacheDir() {
  return path.resolve(process.cwd(), 'data', 'cache', 'lab');
}

function readLabCache(key) {
  try {
    const file = path.join(labCacheDir(), key + '.json');
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && parsed.ok ? parsed : null;
  } catch {
    return null;
  }
}

function writeLabCache(key, value) {
  try {
    const dir = labCacheDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, key + '.json');
    fs.writeFileSync(file + '.tmp', JSON.stringify(value), 'utf8');
    fs.renameSync(file + '.tmp', file);
  } catch {
    /* cache write failure is non-fatal */
  }
}

async function measureLab(url, contentHash) {
  const key = sha256(String(url) + '|' + String(contentHash || ''));
  const cached = readLabCache(key);
  if (cached) return { ...cached, fromCache: true };

  const available = await isRenderAvailable();
  if (!available) return { ok: false, error: 'Chromium not available for lab measurement' };

  const executablePath =
    findChromiumExecutable() || process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium';

  let browser = null;
  let timer = null;
  try {
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent: MOBILE_UA,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      const lab = { lcp: null, lcpUrl: null, lcpTag: null, cls: 0 };
      window.__labMetrics = lab;
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            lab.lcp = e.startTime;
            lab.lcpUrl = e.url || null;
            lab.lcpTag = e.element && e.element.tagName ? e.element.tagName : null;
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch (e) {
        /* ignore */
      }
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (!e.hadRecentInput) lab.cls += e.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch (e) {
        /* ignore */
      }
    });

    const work = (async () => {
      await page.goto(url, { waitUntil: 'load', timeout: 15000 });
      await page.waitForTimeout(1800);
      return page.evaluate(() => {
        const lab = window.__labMetrics || {};
        const nav = performance.getEntriesByType('navigation')[0] || null;
        const resources = performance.getEntriesByType('resource').map((r) => ({
          name: r.name,
          transferSize: r.transferSize || 0,
          initiatorType: r.initiatorType || '',
          startTime: r.startTime || 0,
          requestStart: r.requestStart || 0,
          responseEnd: r.responseEnd || 0,
        }));
        return {
          lcp: typeof lab.lcp === 'number' ? lab.lcp : null,
          lcpUrl: lab.lcpUrl || null,
          lcpTag: lab.lcpTag || null,
          cls: typeof lab.cls === 'number' ? lab.cls : null,
          ttfb: nav && typeof nav.responseStart === 'number' ? nav.responseStart : null,
          navTransfer: nav && typeof nav.transferSize === 'number' ? nav.transferSize : 0,
          resources,
        };
      });
    })();

    const capped = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`lab measurement exceeded ${LAB_CAP_MS / 1000}s cap`)),
        LAB_CAP_MS
      );
    });
    const raw = await Promise.race([work, capped]);

    const resources = Array.isArray(raw.resources) ? raw.resources : [];
    const transferBytes =
      (n(raw.navTransfer) || 0) + resources.reduce((s, r) => s + (n(r.transferSize) || 0), 0);

    let lcpSubparts = null;
    if (raw.lcp != null && raw.ttfb != null) {
      const match = raw.lcpUrl ? resources.find((r) => r.name === raw.lcpUrl) : null;
      if (match && match.responseEnd > 0) {
        lcpSubparts = {
          ttfbMs: Math.round(raw.ttfb),
          loadDelayMs: Math.round(Math.max(0, match.requestStart - raw.ttfb)),
          loadDurationMs: Math.round(Math.max(0, match.responseEnd - match.requestStart)),
          renderDelayMs: Math.round(Math.max(0, raw.lcp - match.responseEnd)),
          resource: raw.lcpUrl,
        };
      } else {
        lcpSubparts = {
          ttfbMs: Math.round(raw.ttfb),
          loadDelayMs: 0,
          loadDurationMs: 0,
          renderDelayMs: Math.round(Math.max(0, raw.lcp - raw.ttfb)),
          resource: null, // text-based LCP (no resource URL)
        };
      }
    }

    const result = {
      ok: true,
      url,
      lcpMs: raw.lcp != null ? Math.round(raw.lcp) : null,
      cls: raw.cls != null ? Math.round(raw.cls * 1000) / 1000 : null,
      ttfbMs: raw.ttfb != null ? Math.round(raw.ttfb) : null,
      transferBytes,
      lcpUrl: raw.lcpUrl || null,
      lcpTag: raw.lcpTag || null,
      lcpSubparts,
      measuredAt: new Date().toISOString(),
    };
    writeLabCache(key, result);
    return result;
  } catch (err) {
    // First line only, ANSI stripped — playwright errors embed verbose call logs.
    const raw = String(err && err.message ? err.message : err);
    // eslint-disable-next-line no-control-regex
    const clean = raw.replace(new RegExp('\\u001b?\\[[0-9;]*m', 'g'), '').split('\n')[0].trim();
    return { ok: false, error: clean };
  } finally {
    if (timer) clearTimeout(timer);
    if (browser) {
      try {
        await browser.close();
      } catch {
        /* ignore */
      }
    }
  }
}

async function getLabFor(ctx, page) {
  if (!page || !page.url) return null;
  const st = getState(ctx);
  if (!st.lab) st.lab = new Map();
  if (st.lab.has(page.url)) return st.lab.get(page.url);
  if (st.lab.size >= LAB_URL_BUDGET) return null;
  const promise = measureLab(page.url, page.contentHash || null).catch((e) => ({
    ok: false,
    error: String(e && e.message ? e.message : e),
  }));
  st.lab.set(page.url, promise);
  return promise;
}

// ---------------------------------------------------------------------------
// Tier resolution per slot
// ---------------------------------------------------------------------------

async function getTierFor(ctx, slotName) {
  const st = getState(ctx);
  if (!st.tiers) st.tiers = {};
  if (!st.tiers[slotName]) {
    st.tiers[slotName] = (async () => {
      const slots = computeSlots(ctx);
      const page = slots[slotName] || null;
      if (!page) return { url: null, field: null, fieldSource: null, psiLab: null, lab: null, psiError: null };
      const psi = await getPsiAll(ctx).catch(() => null);
      const p = psi && psi[slotName] ? psi[slotName] : null;
      const field = p && p.field ? p.field : null;
      const psiLab = p && p.psiLab ? p.psiLab : null;
      let lab = null;
      if (!field && !psiLab) lab = await getLabFor(ctx, page);
      return {
        url: page.url,
        field,
        fieldSource: p ? p.fieldSource : null,
        psiLab,
        psiPerfScore: p ? p.psiPerfScore : null,
        lab: lab && lab.ok ? lab : null,
        labError: lab && !lab.ok ? lab.error : null,
        psiError: p && p.error ? p.error : psi && !psi.available ? 'No PSI API key configured' : null,
      };
    })();
  }
  return st.tiers[slotName];
}

// One-line human summary of what we know about a slot, tier-labelled.
function describeTier(label, t) {
  if (!t || !t.url) return `${label}: not present in crawl.`;
  if (t.field) {
    const f = t.field;
    return (
      `${label} ${t.url} — field p75 (CrUX 28-day mobile via PSI, ${t.fieldSource}): ` +
      `LCP ${f.lcpMs != null ? sec(f.lcpMs) : 'n/a'}, INP ${f.inpMs != null ? ms(f.inpMs) : 'n/a'}, ` +
      `CLS ${f.cls != null ? f.cls.toFixed(2) : 'n/a'}, TTFB ${f.ttfbMs != null ? ms(f.ttfbMs) : 'n/a'}.`
    );
  }
  if (t.psiLab) {
    const l = t.psiLab;
    return (
      `${label} ${t.url} — lab (PSI Lighthouse, simulated mobile; NOT field data): ` +
      `LCP ${l.lcpMs != null ? sec(l.lcpMs) : 'n/a'}, CLS ${l.cls != null ? l.cls.toFixed(2) : 'n/a'}, ` +
      `TTFB ${l.ttfbMs != null ? ms(l.ttfbMs) : 'n/a'}.`
    );
  }
  if (t.lab) {
    const l = t.lab;
    return (
      `${label} ${t.url} — local lab (Chromium 390x844, unthrottled; NOT field data): ` +
      `LCP ${l.lcpMs != null ? sec(l.lcpMs) : 'n/a'}, CLS ${l.cls != null ? l.cls.toFixed(3) : 'n/a'}, ` +
      `TTFB ${l.ttfbMs != null ? ms(l.ttfbMs) : 'n/a'}.`
    );
  }
  return `${label} ${t.url} — no field or lab measurement available.`;
}

// Shared 44-style logic: field -> pass/fail; else lab -> pass/fail with the
// mandatory disclaimer; else needs_data.
function assessMetric(t, metric, threshold, fmt, extraFieldNote = '', extraLabNote = '') {
  if (t && t.field && t.field[metric] != null) {
    const v = t.field[metric];
    const ok = v <= threshold;
    return {
      status: ok ? 'pass' : 'fail',
      tier: 'field',
      value: v,
      evidence:
        `Field p75 ${fmt(v)} vs threshold ${fmt(threshold)} (CrUX 28-day mobile via PSI API, ` +
        `${t.fieldSource}) for ${t.url}.` +
        (extraFieldNote ? ' ' + extraFieldNote : ''),
    };
  }
  const labSource = t && t.psiLab && t.psiLab[metric] != null ? 'psiLab' : t && t.lab && t.lab[metric] != null ? 'lab' : null;
  if (labSource) {
    const src = t[labSource];
    const v = src[metric];
    const ok = v <= threshold;
    const how =
      labSource === 'psiLab'
        ? 'PSI Lighthouse simulated mobile; no CrUX field data exists for this URL/origin yet'
        : `local Chromium, 390x844 mobile viewport, unthrottled (${LAB_DISCLAIMER})`;
    return {
      status: ok ? 'pass' : 'fail',
      tier: labSource === 'psiLab' ? 'lab (PSI Lighthouse)' : 'lab (local Chromium)',
      value: v,
      evidence:
        `Lab ${fmt(v)} vs threshold ${fmt(threshold)} for ${t.url} — ${how}.` +
        (extraLabNote ? ' ' + extraLabNote : ''),
    };
  }
  return { status: 'needs_data', tier: null, value: null, evidence: null };
}

function needsDataEvidence(ctx, t, what) {
  const parts = [`No field data available for ${what}`];
  if (t && t.psiError) parts.push(`(${t.psiError})`);
  else parts.push('(PSI API key not configured in Settings)');
  if (t && t.labError) {
    parts.push(`Lab measurement failed: ${t.labError}.`);
    parts.push('Add a PSI API key in Settings for free CrUX field data.');
  } else {
    parts.push('Lab fallback unavailable (Chromium not installed).');
    parts.push('Add a PSI API key in Settings for free CrUX field data, or install Chromium for a lab approximation.');
  }
  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// STATIC helpers (tier 3)
// ---------------------------------------------------------------------------

function heroImage(doc) {
  const imgs = doc && Array.isArray(doc.images) ? doc.images : [];
  for (const img of imgs) {
    if (!img || !img.src || typeof img.src !== 'string') continue;
    if (img.src.startsWith('data:')) continue;
    const w = n(img.width);
    const h = n(img.height);
    if ((w != null && w <= 3) || (h != null && h <= 3)) continue; // tracking pixel / spacer
    if (/(pixel|spacer|blank|1x1)\b/i.test(img.src)) continue;
    return img;
  }
  return null;
}

function hasDim(v) {
  const x = n(v);
  if (x != null) return x > 0;
  // percentage / css-length attribute values still reserve space
  return typeof v === 'string' && /^\s*\d+(\.\d+)?(%|px)?\s*$/.test(v);
}

function isModernFormat(img) {
  const hay = `${img.src || ''} ${img.srcset || ''}`;
  return /\.(webp|avif)([?#]|$|\s|,)/i.test(hay) || /[?&](fm|format|auto)=(webp|avif)/i.test(hay);
}

// Unique external script URLs across the crawl; fetch a capped sample and sum
// byte sizes. Memoized per audit; every fetch cached on disk.
async function getThirdParty(ctx) {
  const st = getState(ctx);
  if (st.thirdPartyPromise) return st.thirdPartyPromise;
  st.thirdPartyPromise = (async () => {
    const pages = htmlPages(ctx);
    const sameSite = sameSiteFn(ctx);
    const byUrl = new Map(); // scriptUrl -> Set(pageUrl)
    let inlineBytes = 0;
    for (const p of pages) {
      const scripts = p.doc && Array.isArray(p.doc.scripts) ? p.doc.scripts : [];
      for (const s of scripts) {
        if (!s) continue;
        if (s.inline) {
          inlineBytes += n(s.bytes) || 0;
          continue;
        }
        const abs = absUrl(s.src, p.url);
        if (!abs || sameSite(abs)) continue;
        if (!byUrl.has(abs)) byUrl.set(abs, new Set());
        byUrl.get(abs).add(p.url);
      }
    }
    const unique = [...byUrl.keys()].sort(
      (a, b) => byUrl.get(b).size - byUrl.get(a).size || a.localeCompare(b)
    );
    const toFetch = unique.slice(0, 20);
    const fetched = await Promise.all(
      toFetch.map(async (u) => {
        const res = await fetchUrl(u, { cache: true, timeoutMs: 10000, maxBytes: 3_000_000 });
        return {
          url: u,
          bytes: res && !res.error && res.status === 200 ? n(res.bytes) || 0 : null,
          status: res ? res.status : 0,
          error: res && res.error ? res.error : null,
          pages: byUrl.get(u).size,
        };
      })
    );
    const measured = fetched.filter((f) => f.bytes != null);
    const totalBytes = measured.reduce((s, f) => s + f.bytes, 0);
    const byHost = new Map();
    for (const f of measured) {
      let host = '';
      try {
        host = new URL(f.url).hostname;
      } catch {
        host = f.url;
      }
      byHost.set(host, (byHost.get(host) || 0) + f.bytes);
    }
    return {
      uniqueCount: unique.length,
      fetched,
      measuredCount: measured.length,
      totalBytes,
      inlineBytes,
      byHost: [...byHost.entries()].sort((a, b) => b[1] - a[1]),
      pagesScanned: pages.length,
    };
  })();
  return st.thirdPartyPromise;
}

// First same-origin stylesheets (cap 5), combined text. Memoized + disk-cached.
async function getStylesheetSample(ctx) {
  const st = getState(ctx);
  if (st.cssPromise) return st.cssPromise;
  st.cssPromise = (async () => {
    const pages = htmlPages(ctx);
    const sameSite = sameSiteFn(ctx);
    const urls = [];
    const seen = new Set();
    for (const p of pages) {
      const sheets = p.doc && Array.isArray(p.doc.stylesheets) ? p.doc.stylesheets : [];
      for (const s of sheets) {
        const abs = absUrl(s && s.href, p.url);
        if (!abs || seen.has(abs) || !sameSite(abs)) continue;
        seen.add(abs);
        urls.push(abs);
        if (urls.length >= 5) break;
      }
      if (urls.length >= 5) break;
    }
    let css = '';
    const fetchedUrls = [];
    for (const u of urls) {
      const res = await fetchUrl(u, { cache: true, timeoutMs: 10000, maxBytes: 2_000_000 });
      if (res && !res.error && res.status === 200 && typeof res.body === 'string') {
        css += '\n' + res.body;
        fetchedUrls.push(u);
      }
    }
    return {
      urls: fetchedUrls,
      hasFontFace: /@font-face/i.test(css),
      hasFontDisplay: /font-display\s*:/i.test(css),
      hasAspectRatio: /aspect-ratio\s*:/i.test(css),
    };
  })();
  return st.cssPromise;
}

// Sample of content images (cap 10 fetches), sizes measured. Memoized + cached.
async function getImageSample(ctx) {
  const st = getState(ctx);
  if (st.imgPromise) return st.imgPromise;
  st.imgPromise = (async () => {
    const pages = htmlPages(ctx);
    const candidates = [];
    const seen = new Set();
    const push = (raw, base, note) => {
      const abs = absUrl(raw, base);
      if (!abs || seen.has(abs) || abs.startsWith('data:')) return;
      seen.add(abs);
      candidates.push({ url: abs, note });
    };
    // hero images first (most likely LCP), then the rest
    for (const p of pages) {
      const hero = heroImage(p.doc);
      if (hero) push(hero.src, p.url, `hero image on ${p.url}`);
    }
    for (const p of pages) {
      const imgs = p.doc && Array.isArray(p.doc.images) ? p.doc.images : [];
      for (const img of imgs) {
        if (candidates.length >= 40) break;
        if (img && img.src) push(img.src, p.url, `image on ${p.url}`);
      }
      if (candidates.length >= 40) break;
    }
    const sample = candidates.slice(0, 10);
    const fetched = await Promise.all(
      sample.map(async (c) => {
        const res = await fetchUrl(c.url, { cache: true, timeoutMs: 10000, maxBytes: 4_000_000 });
        return {
          ...c,
          bytes: res && !res.error && res.status === 200 ? n(res.bytes) || 0 : null,
          status: res ? res.status : 0,
        };
      })
    );
    return { fetched, candidateCount: candidates.length };
  })();
  return st.imgPromise;
}

// ---------------------------------------------------------------------------
// Checkers
// ---------------------------------------------------------------------------

export const checkers = {
  // 44 — LCP p75 ≤ 2.5s mobile (field first, lab fallback, else needs_data)
  44: async (ctx) => {
    const t = await getTierFor(ctx, 'home');
    if (!t.url) return R('needs_data', 'No crawled HTML page available to measure.');
    const a = assessMetric(t, 'lcpMs', LCP_MS, sec);
    if (a.status !== 'needs_data') {
      return R(
        a.status,
        a.evidence,
        a.status === 'fail' ? [{ url: t.url, note: `LCP ${sec(a.value)} (${a.tier})` }] : [],
        { lcpMs: a.value, tier: a.tier, thresholdMs: LCP_MS }
      );
    }
    return R('needs_data', needsDataEvidence(ctx, t, `LCP on ${t.url}`));
  },

  // 45 — INP p75 ≤ 200ms mobile. Field data only: INP is interaction-driven and
  // not synthetically measurable. Enriched with script-weight context.
  45: async (ctx) => {
    const t = await getTierFor(ctx, 'home');
    if (!t.url) return R('needs_data', 'No crawled HTML page available to measure.');
    if (t.field && t.field.inpMs != null) {
      const v = t.field.inpMs;
      const ok = v <= INP_MS;
      return R(
        ok ? 'pass' : 'fail',
        `Field p75 INP ${ms(v)} vs threshold ${INP_MS}ms (CrUX 28-day mobile via PSI API, ${t.fieldSource}) for ${t.url}.`,
        ok ? [] : [{ url: t.url, note: `field INP p75 ${ms(v)}` }],
        { inpMs: v, tier: 'field', thresholdMs: INP_MS }
      );
    }
    let scriptCtx = '';
    let metrics = null;
    try {
      const tp = await getThirdParty(ctx);
      scriptCtx =
        ` Context (static tier): ${tp.uniqueCount} unique third-party scripts (sampled ${tp.measuredCount}, ` +
        `${kb(tp.totalBytes)} decoded) + ~${kb(tp.inlineBytes)} inline JS across ${tp.pagesScanned} pages — ` +
        `script weight is the main INP driver.`;
      metrics = { thirdPartyScripts: tp.uniqueCount, thirdPartyBytesSampled: tp.totalBytes, inlineScriptBytes: tp.inlineBytes };
    } catch {
      /* static context is best-effort */
    }
    const tbt =
      t.psiLab && t.psiLab.tbtMs != null
        ? ` PSI Lighthouse Total Blocking Time ${ms(t.psiLab.tbtMs)} (lab proxy only — NOT field INP).`
        : '';
    return R(
      'needs_data',
      `INP requires real-user field data (interactions cannot be measured synthetically). ` +
        (t.psiError ? `${t.psiError}. ` : '') +
        `Add a PSI API key in Settings to pull CrUX field INP.` +
        tbt +
        scriptCtx,
      [],
      metrics
    );
  },

  // 46 — CLS p75 ≤ 0.1 mobile
  46: async (ctx) => {
    const t = await getTierFor(ctx, 'home');
    if (!t.url) return R('needs_data', 'No crawled HTML page available to measure.');
    const fmtCls = (v) => (n(v) == null ? '?' : Number(v).toFixed(3));
    const a = assessMetric(
      t,
      'cls',
      CLS_MAX,
      fmtCls,
      '',
      'Load-time lab CLS under-measures (no scroll/interaction shifts).'
    );
    if (a.status !== 'needs_data') {
      return R(
        a.status,
        a.evidence,
        a.status === 'fail' ? [{ url: t.url, note: `CLS ${fmtCls(a.value)} (${a.tier})` }] : [],
        { cls: a.value, tier: a.tier, threshold: CLS_MAX }
      );
    }
    return R('needs_data', needsDataEvidence(ctx, t, `CLS on ${t.url}`));
  },

  // 47 — GSC CWV report: 0 Poor groups, ≥90% Good — always needs GSC, but
  // enriched with whatever tier-1/2 numbers we already have.
  47: async (ctx) => {
    const home = await getTierFor(ctx, 'home');
    const loc = await getTierFor(ctx, 'location');
    const deep = await getTierFor(ctx, 'deep');
    const lines = [
      describeTier('Homepage', home),
      loc && loc.url ? describeTier('Location page', loc) : null,
      deep && deep.url ? describeTier('Deep template', deep) : null,
    ].filter(Boolean);
    return R(
      'needs_data',
      'Requires Google Search Console → Experience → Core Web Vitals (Mobile): assert 0 URL groups in Poor and ≥90% Good. ' +
        'Our per-URL measurements for context: ' +
        lines.join(' ')
    );
  },

  // 48 — TTFB p75 ≤ 800ms
  48: async (ctx) => {
    const t = await getTierFor(ctx, 'home');
    if (!t.url) return R('needs_data', 'No crawled HTML page available to measure.');
    const a = assessMetric(
      t,
      'ttfbMs',
      TTFB_MS,
      ms,
      'Above 800ms TTFB, LCP ≤2.5s becomes arithmetically hard.',
      'Above 800ms TTFB, LCP ≤2.5s becomes arithmetically hard.'
    );
    if (a.status !== 'needs_data') {
      return R(
        a.status,
        a.evidence,
        a.status === 'fail' ? [{ url: t.url, note: `TTFB ${ms(a.value)} (${a.tier})` }] : [],
        { ttfbMs: a.value, tier: a.tier, thresholdMs: TTFB_MS }
      );
    }
    return R('needs_data', needsDataEvidence(ctx, t, `TTFB on ${t.url}`));
  },

  // 49 — LCP subpart breakdown; render delay < 10% of LCP. Only derivable when
  // our local lab ran (resource timing); otherwise needs_data with guidance.
  49: async (ctx) => {
    const t = await getTierFor(ctx, 'home');
    if (t && t.lab && t.lab.lcpSubparts && t.lab.lcpMs) {
      const s = t.lab.lcpSubparts;
      const share = t.lab.lcpMs > 0 ? s.renderDelayMs / t.lab.lcpMs : 0;
      const ok = share < 0.1;
      return R(
        ok ? 'pass' : 'warn',
        `LCP subparts for ${t.url} (${LAB_DISCLAIMER}): TTFB ${ms(s.ttfbMs)}, resource load delay ${ms(s.loadDelayMs)}, ` +
          `load duration ${ms(s.loadDurationMs)}, render delay ${ms(s.renderDelayMs)} = ${(share * 100).toFixed(0)}% of ` +
          `LCP ${sec(t.lab.lcpMs)} (target <10%).` +
          (s.resource ? ` LCP resource: ${s.resource}.` : ' LCP element is text-based (no resource fetch).'),
        ok ? [] : [{ url: t.url, note: `render delay ${(share * 100).toFixed(0)}% of LCP` }],
        { ...s, lcpMs: t.lab.lcpMs, renderDelayShare: Math.round(share * 100), tier: 'lab' }
      );
    }
    return R(
      'needs_data',
      'LCP subpart breakdown (TTFB / resource load delay / load duration / render delay) needs a lab trace per template. ' +
        (t && t.field ? describeTier('Field context', t) + ' ' : '') +
        'Run Chrome DevTools Performance panel or install Chromium here for an automatic lab approximation. ' +
        'Target: render delay under 10% of LCP.'
    );
  },

  // 50 — STATIC: LCP/hero image must not be lazy-loaded; prioritize it instead.
  50: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R('needs_data', 'No crawled HTML pages to inspect.');
    const affected = [];
    let heroCount = 0;
    let priorityCount = 0;
    for (const p of pages) {
      const hero = heroImage(p.doc);
      if (!hero) continue;
      heroCount += 1;
      if (String(hero.fetchpriority || '').toLowerCase() === 'high') priorityCount += 1;
      if (String(hero.loading || '').toLowerCase() === 'lazy') {
        affected.push({ url: p.url, note: `hero/first content image loading="lazy" (${fname(hero.src)})` });
      }
    }
    if (heroCount === 0) {
      return R('not_applicable', `Static scan of ${pages.length} pages found no content images (text-based LCP likely).`);
    }
    if (affected.length) {
      return R(
        'fail',
        `Static scan: ${affected.length}/${heroCount} pages lazy-load their hero/first content image — the likely LCP ` +
          `element. Lazy-loading the LCP image adds its full load delay to LCP. Remove loading="lazy" from it, add ` +
          `fetchpriority="high" and <link rel="preload" as="image"> in <head>. ` +
          `(Preload tags are not extracted by this crawler — verify manually.)`,
        affected,
        { pagesWithHero: heroCount, lazyHeroPages: affected.length, heroFetchPriorityHigh: priorityCount }
      );
    }
    return R(
      'pass',
      `Static scan: no page lazy-loads its hero/first content image (${heroCount} pages with a hero image). ` +
        `${priorityCount}/${heroCount} heroes carry fetchpriority="high"` +
        (priorityCount < heroCount
          ? ' — adding it (plus <link rel="preload" as="image">) further shortens LCP load delay.'
          : '.'),
      [],
      { pagesWithHero: heroCount, lazyHeroPages: 0, heroFetchPriorityHigh: priorityCount }
    );
  },

  // 51 — INP diagnosis via Long Animation Frames API in RUM — needs RUM.
  51: async (ctx) => {
    const t = await getTierFor(ctx, 'home');
    return R(
      'needs_data',
      'Requires RUM instrumentation — not observable by crawling. Implementation: observe ' +
        `PerformanceObserver({type:'long-animation-frame'}) and report frames >50ms with scripts[].invoker + ` +
        `scripts[].sourceURL to your analytics, segmented by page group and device. The invoker attribution names the ` +
        'exact script/handler responsible for slow interactions.' +
        (t && t.field && t.field.inpMs != null
          ? ` Field context: INP p75 is ${ms(t.field.inpMs)} (CrUX via PSI)${t.field.inpMs > INP_MS ? ' — over the 200ms threshold, so this diagnosis work is warranted now.' : '.'}`
          : '')
    );
  },

  // 52 — input delay <50ms, presentation delay <100ms — needs RUM event timing.
  52: async (ctx) => {
    const t = await getTierFor(ctx, 'home');
    return R(
      'needs_data',
      'Requires RUM event-timing data — not observable by crawling. Implementation: use web-vitals v5 ' +
        "attribution build (onINP with attribution) to split INP into inputDelay (<50ms target), processingDuration and " +
        "presentationDelay (<100ms target). Long input delay = main thread busy at interaction time: break long tasks with " +
        'scheduler.yield() (or setTimeout chunking) and move third-party work off the critical path.' +
        (t && t.field && t.field.inpMs != null
          ? ` Field context: INP p75 ${ms(t.field.inpMs)} (CrUX via PSI).`
          : '')
    );
  },

  // 53 — STATIC: explicit width+height on media; font-display in CSS.
  53: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R('needs_data', 'No crawled HTML pages to inspect.');
    const affected = [];
    let totalImgs = 0;
    let totalMissing = 0;
    let totalIframes = 0;
    for (const p of pages) {
      const imgs = p.doc && Array.isArray(p.doc.images) ? p.doc.images : [];
      const iframes = p.doc && Array.isArray(p.doc.iframes) ? p.doc.iframes : [];
      totalIframes += iframes.length;
      const real = imgs.filter((i) => i && i.src && !String(i.src).startsWith('data:'));
      totalImgs += real.length;
      const missing = real.filter((i) => !(hasDim(i.width) && hasDim(i.height)));
      totalMissing += missing.length;
      if (missing.length) {
        affected.push({
          url: p.url,
          note: `${missing.length}/${real.length} images missing explicit width+height (e.g. ${fname(missing[0].src)})`,
        });
      }
    }
    let css = null;
    try {
      css = await getStylesheetSample(ctx);
    } catch {
      css = null;
    }
    const fontNote = css
      ? css.hasFontFace
        ? css.hasFontDisplay
          ? ' Fonts: @font-face found with font-display set (checked first ' + css.urls.length + ' same-origin stylesheets).'
          : ' Fonts: @font-face WITHOUT font-display in the first ' + css.urls.length + ' same-origin stylesheets — add font-display: swap (or optional) + <link rel="preload" as="font"> to stop font-swap layout shifts.'
        : ' Fonts: no @font-face in the sampled same-origin stylesheets.'
      : ' Fonts: stylesheet sample unavailable.';
    const aspectNote = css && css.hasAspectRatio ? ' CSS aspect-ratio rules found — some flagged images may be covered by CSS.' : '';
    const iframeNote = totalIframes
      ? ` ${totalIframes} iframes present — the parser does not extract iframe dimensions; verify each reserves space (width/height or aspect-ratio) manually.`
      : '';
    const fontWarn = css && css.hasFontFace && !css.hasFontDisplay;
    if (affected.length) {
      return R(
        'fail',
        `Static scan: ${totalMissing}/${totalImgs} images across ${affected.length} pages lack explicit width+height ` +
          `attributes, so the browser cannot reserve space and each late image shifts layout (CLS). Add width/height ` +
          `(or CSS aspect-ratio) to 100% of images and iframes; reserve min-height for ads/embeds/cookie banners.` +
          aspectNote +
          fontNote +
          iframeNote,
        affected,
        { totalImages: totalImgs, missingDims: totalMissing, iframes: totalIframes, fontDisplayMissing: !!fontWarn }
      );
    }
    return R(
      fontWarn ? 'warn' : 'pass',
      `Static scan: all ${totalImgs} images across ${pages.length} pages carry explicit width+height.` +
        fontNote +
        iframeNote,
      [],
      { totalImages: totalImgs, missingDims: 0, iframes: totalIframes, fontDisplayMissing: !!fontWarn }
    );
  },

  // 54 — third-party JS ≤150KB compressed total.
  54: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R('needs_data', 'No crawled HTML pages to inspect.');
    const tp = await getThirdParty(ctx);
    if (tp.uniqueCount === 0) {
      return R('pass', `Static scan of ${tp.pagesScanned} pages found no third-party scripts. Budget: ≤150KB compressed total.`, [], { thirdPartyScripts: 0, totalBytes: 0 });
    }
    const top = tp.byHost
      .slice(0, 4)
      .map(([h, b]) => `${h} ${kb(b)}`)
      .join(', ');
    const affected = tp.fetched
      .filter((f) => f.bytes != null)
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, AFFECTED_CAP)
      .map((f) => ({ url: f.url, note: `${kb(f.bytes)} decoded, referenced on ${f.pages} page(s)` }));
    const over = tp.totalBytes > THIRD_PARTY_BUDGET_BYTES;
    const sizeNote =
      'Sizes are decoded (uncompressed) bytes and so approximate the compressed 150KB budget conservatively — ' +
      'actual compressed transfer is smaller. Main-thread blocking (>250ms per third party) needs a lab trace and is not measured here.';
    return R(
      over ? 'fail' : 'pass',
      `Static tier: ${tp.uniqueCount} unique third-party scripts across ${tp.pagesScanned} pages; fetched ` +
        `${tp.measuredCount} (cap 20) totalling ${kb(tp.totalBytes)} vs 150KB budget. Heaviest hosts: ${top || 'n/a'}. ` +
        sizeNote,
      over ? affected : [],
      { thirdPartyScripts: tp.uniqueCount, sampledScripts: tp.measuredCount, totalBytes: tp.totalBytes, budgetBytes: THIRD_PARTY_BUDGET_BYTES }
    );
  },

  // 55 — modern image formats (AVIF/WebP), srcset+sizes, no oversized files.
  55: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R('needs_data', 'No crawled HTML pages to inspect.');
    let total = 0;
    let modern = 0;
    let withSrcset = 0;
    let withSizes = 0;
    for (const p of pages) {
      const imgs = (p.doc && Array.isArray(p.doc.images) ? p.doc.images : []).filter(
        (i) => i && i.src && !String(i.src).startsWith('data:')
      );
      total += imgs.length;
      for (const img of imgs) {
        if (isModernFormat(img)) modern += 1;
        if (img.srcset) withSrcset += 1;
        if (img.sizes) withSizes += 1;
      }
    }
    if (total === 0) return R('not_applicable', 'No content images found in the crawl.');
    let sample = { fetched: [], candidateCount: 0 };
    try {
      sample = await getImageSample(ctx);
    } catch {
      /* best-effort */
    }
    const big = sample.fetched.filter((f) => f.bytes != null && f.bytes > BIG_IMAGE_BYTES);
    const share = total ? modern / total : 0;
    const summary =
      `Static tier: ${modern}/${total} images (${Math.round(share * 100)}%) use WebP/AVIF; ${withSrcset} have srcset, ` +
      `${withSizes} have sizes. Fetched sample of ${sample.fetched.length} images (cap 10): ` +
      `${big.length} over 200KB. Note: rendered-vs-intrinsic 2x oversize needs a rendered viewport and is not measured here.`;
    if (big.length) {
      return R(
        'fail',
        summary + ' Convert oversized images to AVIF/WebP and serve responsive sizes via srcset+sizes.',
        big.map((f) => ({ url: f.url, note: `${kb(f.bytes)} — ${f.note}` })),
        { totalImages: total, modernShare: Math.round(share * 100), srcsetCount: withSrcset, oversized: big.length }
      );
    }
    if (share < 0.5 && total >= 3) {
      return R(
        'warn',
        summary + ' Under half the images use a modern format — convert JPEG/PNG to AVIF or WebP.',
        [],
        { totalImages: total, modernShare: Math.round(share * 100), srcsetCount: withSrcset, oversized: 0 }
      );
    }
    return R('pass', summary, [], {
      totalImages: total,
      modernShare: Math.round(share * 100),
      srcsetCount: withSrcset,
      oversized: 0,
    });
  },

  // 56 — Brotli/gzip on HTML, HTTP/3 hint, immutable caching on hashed assets.
  56: async (ctx) => {
    const home = homepageOf(ctx);
    if (!home) return R('needs_data', 'No crawled homepage to inspect.');
    const headers = home.headers && typeof home.headers === 'object' ? home.headers : {};
    const enc = String(headers['content-encoding'] || '').toLowerCase();
    const altSvc = String(headers['alt-svc'] || '');
    const h3 = /h3/i.test(altSvc);
    const hasBr = /\bbr\b/.test(enc) || /zstd/.test(enc);
    const hasGzip = /gzip|deflate/.test(enc);

    // hashed-name assets: fetch up to 5, look for long-lived immutable caching
    const pages = htmlPages(ctx);
    const sameSite = sameSiteFn(ctx);
    const hashedRe = /[.\-_][0-9a-f]{8,}[.\-_][^/]*\.(js|css)([?#]|$)|\.[0-9a-f]{16,}\.(js|css)([?#]|$)/i;
    const hashed = [];
    const seen = new Set();
    for (const p of pages) {
      const refs = []
        .concat(p.doc && Array.isArray(p.doc.scripts) ? p.doc.scripts.map((s) => s && s.src) : [])
        .concat(p.doc && Array.isArray(p.doc.stylesheets) ? p.doc.stylesheets.map((s) => s && s.href) : []);
      for (const raw of refs) {
        const abs = absUrl(raw, p.url);
        if (!abs || seen.has(abs) || !sameSite(abs) || !hashedRe.test(abs)) continue;
        seen.add(abs);
        hashed.push(abs);
        if (hashed.length >= 5) break;
      }
      if (hashed.length >= 5) break;
    }
    const assetResults = await Promise.all(
      hashed.map(async (u) => {
        const res = await fetchUrl(u, { cache: true, timeoutMs: 10000, maxBytes: 2_000_000 });
        const cc = res && res.headers ? String(res.headers['cache-control'] || '') : '';
        const maxAge = (() => {
          const m = cc.match(/max-age\s*=\s*(\d+)/i);
          return m ? parseInt(m[1], 10) : 0;
        })();
        return { url: u, cacheControl: cc, immutable: /immutable/i.test(cc) && maxAge >= 31536000, longLived: maxAge >= 31536000 };
      })
    );
    const immutableCount = assetResults.filter((a) => a.immutable).length;
    const longLivedCount = assetResults.filter((a) => a.longLived).length;

    const parts = [];
    parts.push(
      enc
        ? `Homepage HTML served with content-encoding: ${enc}${hasBr ? ' (brotli/zstd — good)' : hasGzip ? ' (gzip only — enable brotli for ~15-20% smaller text assets)' : ''}.`
        : 'Homepage HTML has NO content-encoding header — HTML/CSS/JS appear uncompressed (or the header was stripped upstream).'
    );
    parts.push(h3 ? `alt-svc advertises HTTP/3 (${altSvc.slice(0, 60)}).` : 'No alt-svc h3 hint — HTTP/2 vs /3 cannot be verified from this client; confirm the server speaks at least HTTP/2.');
    if (assetResults.length) {
      parts.push(
        `Hashed-name assets: ${immutableCount}/${assetResults.length} sampled carry Cache-Control: public, max-age=31536000, immutable` +
          (immutableCount < assetResults.length ? ` (${longLivedCount} are ≥1y without "immutable").` : '.')
      );
    } else {
      parts.push('No hashed-filename assets detected in the crawl (immutable-caching check not applicable).');
    }
    const affected = assetResults
      .filter((a) => !a.immutable)
      .map((a) => ({ url: a.url, note: `Cache-Control: ${a.cacheControl || '(none)'}` }));
    let status;
    if (!enc && !hasGzip && !hasBr) status = 'fail';
    else if (!hasBr || (assetResults.length && immutableCount === 0)) status = 'warn';
    else status = 'pass';
    return R(status, 'Static tier (origin response headers): ' + parts.join(' '), status === 'pass' ? [] : affected, {
      contentEncoding: enc || null,
      http3Hint: h3,
      hashedAssetsSampled: assetResults.length,
      immutableCount,
    });
  },

  // 57 — render-blocking CSS ≤1 file; non-critical JS deferred.
  57: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R('needs_data', 'No crawled HTML pages to inspect.');
    const affected = [];
    let worstCss = 0;
    let worstSync = 0;
    for (const p of pages) {
      const sheets = p.doc && Array.isArray(p.doc.stylesheets) ? p.doc.stylesheets : [];
      const blocking = sheets.filter((s) => {
        const m = String((s && s.media) || '').trim().toLowerCase();
        return !m || m === 'all' || m === 'screen' || m.startsWith('screen ') || m.startsWith('screen,');
      }).length;
      const scripts = p.doc && Array.isArray(p.doc.scripts) ? p.doc.scripts : [];
      const sync = scripts.filter(
        (s) => s && !s.inline && s.src && !s.async && !s.defer && (!s.type || /^(text\/javascript|application\/javascript)?$/i.test(s.type))
      ).length;
      worstCss = Math.max(worstCss, blocking);
      worstSync = Math.max(worstSync, sync);
      if (blocking > 1 || sync > 0) {
        affected.push({ url: p.url, note: `${blocking} render-blocking stylesheets, ${sync} sync external scripts` });
      }
    }
    if (!affected.length) {
      return R(
        'pass',
        `Static scan: every page has ≤1 render-blocking stylesheet and no synchronous external scripts. ` +
          `(Critical-CSS ≤50KB and in-head position are not statically verifiable — parser does not record element position.)`,
        [],
        { maxBlockingCss: worstCss, maxSyncScripts: worstSync }
      );
    }
    return R(
      'warn',
      `Static scan: ${affected.length}/${pages.length} pages have >1 render-blocking stylesheet and/or synchronous ` +
        `external scripts (worst page: ${worstCss} blocking CSS files, ${worstSync} sync scripts). Bundle critical CSS ` +
        `into ≤1 file (≤50KB) or inline it; load the rest with media="print" onload-swap or split by media; add ` +
        `defer (or type="module") to non-critical scripts. Script head/body position is approximated — the parser ` +
        `does not record element position.`,
      affected,
      { maxBlockingCss: worstCss, maxSyncScripts: worstSync, pagesAffected: affected.length }
    );
  },

  // 58 — [LP] location page LCP ≤2.5s (44-logic on the location-page PSI slot).
  58: async (ctx) => {
    const t = await getTierFor(ctx, 'location');
    if (!t.url) {
      return R(
        'not_applicable',
        'No location page detected in the crawl (looked for /locations|/branches|/stores|/offices paths and LocalBusiness JSON-LD pages).'
      );
    }
    const behavNote =
      'Local pack clicks are overwhelmingly mobile and the landing experience feeds the ~20% behavioral ranking bucket — a slow location page leaks pack conversions invisibly.';
    const a = assessMetric(t, 'lcpMs', LCP_MS, sec, behavNote, `4G throttling not applied in this run. ${behavNote}`);
    if (a.status !== 'needs_data') {
      return R(
        a.status,
        a.evidence,
        a.status === 'fail' ? [{ url: t.url, note: `location page LCP ${sec(a.value)} (${a.tier})` }] : [{ url: t.url, note: `LCP ${sec(a.value)} (${a.tier})` }],
        { lcpMs: a.value, tier: a.tier, thresholdMs: LCP_MS }
      );
    }
    return R('needs_data', needsDataEvidence(ctx, t, `location-page LCP on ${t.url}`) + ' ' + behavNote, [{ url: t.url, note: 'location page selected for CWV measurement' }]);
  },

  // 220 — location pages green on field CWV (LCP<2.5s, INP<200ms, CLS<0.1, mobile).
  220: async (ctx) => {
    const t = await getTierFor(ctx, 'location');
    if (!t.url) {
      return R(
        'not_applicable',
        'No location page detected in the crawl (looked for /locations|/branches|/stores|/offices paths and LocalBusiness JSON-LD pages).'
      );
    }
    const behavNote =
      'Location pages take the local-pack click (mobile); their landing experience feeds the ~20% behavioral bucket.';
    if (t.field) {
      const f = t.field;
      const bad = [];
      if (f.lcpMs != null && f.lcpMs > LCP_MS) bad.push(`LCP ${sec(f.lcpMs)} > 2.5s`);
      if (f.inpMs != null && f.inpMs > INP_MS) bad.push(`INP ${ms(f.inpMs)} > 200ms`);
      if (f.cls != null && f.cls > CLS_MAX) bad.push(`CLS ${f.cls.toFixed(2)} > 0.1`);
      const known = [f.lcpMs, f.inpMs, f.cls].filter((v) => v != null).length;
      const summary =
        `Field p75 (CrUX 28-day mobile via PSI API, ${t.fieldSource}) for ${t.url}: ` +
        `LCP ${f.lcpMs != null ? sec(f.lcpMs) : 'n/a'}, INP ${f.inpMs != null ? ms(f.inpMs) : 'n/a'}, ` +
        `CLS ${f.cls != null ? f.cls.toFixed(2) : 'n/a'}. ${behavNote}`;
      if (bad.length) {
        return R('fail', summary + ' Failing: ' + bad.join('; ') + '.', [{ url: t.url, note: bad.join('; ') }], {
          lcpMs: f.lcpMs, inpMs: f.inpMs, cls: f.cls, tier: 'field',
        });
      }
      if (known === 0) return R('needs_data', summary + ' No metric values present in CrUX for this slot.');
      return R('pass', summary + ' All available field metrics are within Good thresholds.', [], {
        lcpMs: f.lcpMs, inpMs: f.inpMs, cls: f.cls, tier: 'field',
      });
    }
    const labSrc = t.psiLab || t.lab;
    if (labSrc && (labSrc.lcpMs != null || labSrc.cls != null)) {
      const bad = [];
      if (labSrc.lcpMs != null && labSrc.lcpMs > LCP_MS) bad.push(`LCP ${sec(labSrc.lcpMs)} > 2.5s`);
      if (labSrc.cls != null && labSrc.cls > CLS_MAX) bad.push(`CLS ${labSrc.cls.toFixed(2)} > 0.1`);
      const how = t.psiLab ? 'PSI Lighthouse simulated mobile' : 'local Chromium mobile viewport';
      return R(
        bad.length ? 'fail' : 'pass',
        `No CrUX field data for this location page; ${how} ${LAB_DISCLAIMER}. ` +
          `Lab LCP ${labSrc.lcpMs != null ? sec(labSrc.lcpMs) : 'n/a'}, CLS ${labSrc.cls != null ? labSrc.cls.toFixed(2) : 'n/a'}; ` +
          `INP is not lab-measurable (needs real interactions). ${behavNote}` +
          (bad.length ? ' Failing: ' + bad.join('; ') + '.' : ''),
        bad.length ? [{ url: t.url, note: bad.join('; ') }] : [],
        { lcpMs: labSrc.lcpMs, cls: labSrc.cls, tier: t.psiLab ? 'lab (PSI Lighthouse)' : 'lab (local Chromium)' }
      );
    }
    return R('needs_data', needsDataEvidence(ctx, t, `location-page CWV on ${t.url}`) + ' ' + behavNote);
  },

  // 288 — LCP <2.5s measured from within each target market — needs per-market
  // test nodes; enriched with our single-origin numbers.
  288: async (ctx) => {
    const home = await getTierFor(ctx, 'home');
    const hp = homepageOf(ctx);
    const hreflangCount = hp && hp.doc && Array.isArray(hp.doc.hreflang) ? hp.doc.hreflang.length : 0;
    const marketNote = hreflangCount
      ? ` This site declares ${hreflangCount} hreflang alternates — each market version needs its own in-market measurement.`
      : '';
    return R(
      'needs_data',
      'Requires WebPageTest (or similar) runs from a test node located in each target market — network path, CDN POP ' +
        'and DNS differ per country, so single-origin numbers do not transfer.' +
        marketNote +
        ' Single-origin context: ' +
        describeTier('homepage', home) +
        ' Verify LCP <2.5s from each market, not just per site.'
    );
  },

  // 594 — click-to-call latency (>3s leaks calls). Static: tel: links routed
  // through redirect/tracking domains, DNI scripts.
  594: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R('needs_data', 'No crawled HTML pages to inspect.');
    const sameSite = sameSiteFn(ctx);
    const affected = [];
    let telCount = 0;
    let dniScripts = 0;
    for (const p of pages) {
      const tels = p.doc && Array.isArray(p.doc.telLinks) ? p.doc.telLinks : [];
      telCount += tels.length;
      const scripts = p.doc && Array.isArray(p.doc.scripts) ? p.doc.scripts : [];
      for (const s of scripts) {
        const abs = s && !s.inline ? absUrl(s.src, p.url) : null;
        if (abs && CALL_TRACKING_RE.test(abs)) {
          dniScripts += 1;
          if (affected.length < AFFECTED_CAP) affected.push({ url: p.url, note: `call-tracking/DNI script: ${fname(abs)}` });
          break;
        }
      }
      const links = p.doc && Array.isArray(p.doc.links) ? p.doc.links : [];
      for (const l of links) {
        if (!l || !l.href || !/^https?:/i.test(l.href)) continue;
        const throughTracker = CALL_TRACKING_RE.test(l.href);
        const callTextExternal = /(^|\s)(call( now| us)?|tap to call|phone us)(\s|$)/i.test(String(l.text || '')) && !sameSite(l.href);
        if (throughTracker || callTextExternal) {
          if (affected.length < AFFECTED_CAP) {
            affected.push({ url: p.url, note: `call link routed through external domain: ${l.href.slice(0, 80)}` });
          }
        }
      }
    }
    if (affected.length) {
      return R(
        'warn',
        `Static tier: found ${affected.length} pages with call-tracking/DNI scripts or call links routed through ` +
          `external tracking domains. A redirect chain or slow number-swap script adds latency to tap-to-call; over 3s ` +
          `it leaks calls invisibly. Measure tap→dialer latency on a throttled mobile device; load the DNI script ` +
          `async and keep a real tel: number in the HTML as fallback. ${telCount} direct tel: links found overall.`,
        affected,
        { telLinks: telCount, dniScriptPages: dniScripts }
      );
    }
    if (telCount === 0) {
      return R('needs_data', 'No tel: links found in the crawl — click-to-call latency not assessable (see also the tel: CTA checks).');
    }
    return R(
      'pass',
      `Static tier: ${telCount} tel: links dial directly (no redirect/tracking domain or DNI script detected), so ` +
        'click-to-call latency should be near-instant. Real tap→dialer latency (<3s target) can only be confirmed on a device; ' +
        're-verify if call tracking is ever added.',
      [],
      { telLinks: telCount, dniScriptPages: 0 }
    );
  },

  // 632 — CWV regression alerting on field data (CrUX History API) — needs the
  // alerting pipeline; we emit today's measured values as the baseline.
  632: async (ctx) => {
    const home = await getTierFor(ctx, 'home');
    const loc = await getTierFor(ctx, 'location');
    const baseline = [describeTier('Homepage', home), loc && loc.url ? describeTier('Location page', loc) : null]
      .filter(Boolean)
      .join(' ');
    return R(
      'needs_data',
      'Requires a scheduled pipeline: pull the CrUX History API weekly per URL group (28-day rolling p75, mobile) and ' +
        'alert when LCP >2.5s, INP >200ms or CLS >0.1 for two consecutive periods. Baseline from this audit: ' +
        baseline +
        ' Note: FID was removed from CrUX in September 2024 and ECT was retired January 2025 in favor of RTT — ' +
        'delete both from any dashboard still charting them.',
      [],
      {
        baselineLcpMs: home && home.field ? home.field.lcpMs : home && home.lab ? home.lab.lcpMs : null,
        baselineInpMs: home && home.field ? home.field.inpMs : null,
        baselineCls: home && home.field ? home.field.cls : home && home.lab ? home.lab.cls : null,
        baselineTier: home && home.field ? 'field' : home && (home.psiLab || home.lab) ? 'lab' : null,
      }
    );
  },

  // 633 — RUM (web-vitals v5 attribution → GA4) as the early warning.
  633: async (ctx) => {
    const pages = htmlPages(ctx);
    let rumDetected = false;
    for (const p of pages) {
      const scripts = p.doc && Array.isArray(p.doc.scripts) ? p.doc.scripts : [];
      if (scripts.some((s) => s && s.src && /web-vitals/i.test(String(s.src)))) {
        rumDetected = true;
        break;
      }
    }
    const home = await getTierFor(ctx, 'home');
    return R(
      'needs_data',
      (rumDetected
        ? 'A web-vitals script reference was detected in the HTML (static tier) — verify it is the v5 attribution build and that events reach GA4. '
        : 'No web-vitals script detected in the crawled HTML (static tier — bundled RUM code is not detectable). ') +
        'Requirement: web-vitals v5 attribution build sending LCP element selector, INP target selector and CLS ' +
        "largest-shift source to GA4 with page_group and device dimensions. CrUX field data lags ~28 days; RUM shows a " +
        'regression the day it ships. ' +
        (home && home.field ? describeTier('Current field baseline: homepage', home) : ''),
      [],
      { webVitalsScriptDetected: rumDetected }
    );
  },

  // 634 — Lighthouse CI performance budget gating the build (process check).
  634: async (ctx) => {
    const home = await getTierFor(ctx, 'home');
    const seed =
      home && (home.field || home.psiLab || home.lab)
        ? ' Seed the budget from this audit: ' + describeTier('homepage', home)
        : '';
    return R(
      'needs_data',
      'Process check — requires your CI pipeline: add Lighthouse CI (lhci autorun) with a performance budget ' +
        '(budgets.json: LCP, TBT, transfer sizes per resource type) configured to FAIL the build when exceeded. ' +
        'Lab is the gate, field (CrUX/RUM) is the KPI.' +
        seed
    );
  },
};
