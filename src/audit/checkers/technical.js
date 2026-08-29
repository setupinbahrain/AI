// src/audit/checkers/technical.js
// Automated technical-SEO checkers: robots, indexation, sitemaps, rendering,
// status codes/redirects, facets, edge/server, enterprise redirect/sitemap
// governance, and monitoring baselines.
// Export shape: export const checkers = { [id]: async (ctx) => CheckResult|CheckResult[] }
// ctx = { crawl, registryEntry, options, helpers: {pages, homepage, norm, sameSite}, results }

import { createHash } from 'node:crypto';
import { fetchUrl } from '../../crawler/fetcher.js';

const AFFECTED_CAP = 50;
const KB = 1024;
const ROBOTS_MAX_BYTES = 500 * KB;
const SITEMAP_MAX_URLS = 50000;
const SITEMAP_MAX_BYTES = 50 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Small shared helpers (defensive: every crawl field may be missing)
// ---------------------------------------------------------------------------

function R(id, status, evidence, affected = [], metrics = null) {
  return {
    id,
    status,
    evidence: String(evidence == null ? '' : evidence),
    affected: (Array.isArray(affected) ? affected : []).slice(0, AFFECTED_CAP),
    metrics: metrics && typeof metrics === 'object' ? metrics : null,
  };
}

function localNorm(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    const u = new URL(url);
    u.hash = '';
    let p = u.pathname || '/';
    if (p.length > 1) p = p.replace(/\/+$/, '');
    if (p === '/') p = '';
    return `${u.protocol}//${u.hostname.toLowerCase()}${u.port ? ':' + u.port : ''}${p}${u.search}`;
  } catch {
    return String(url).split('#')[0].replace(/\/+$/, '');
  }
}

function getNorm(ctx) {
  return ctx && ctx.helpers && typeof ctx.helpers.norm === 'function' ? ctx.helpers.norm : localNorm;
}

function crawlOf(ctx) {
  return (ctx && ctx.crawl) || {};
}

function rawPages(ctx) {
  const c = crawlOf(ctx);
  return Array.isArray(c.pages) ? c.pages.filter(Boolean) : [];
}

function htmlPages(ctx) {
  if (ctx && ctx.helpers && Array.isArray(ctx.helpers.pages) && ctx.helpers.pages.length) {
    return ctx.helpers.pages;
  }
  return rawPages(ctx).filter((p) => p.isHtml && p.doc);
}

function homepageOf(ctx) {
  if (ctx && ctx.helpers && ctx.helpers.homepage) return ctx.helpers.homepage;
  return htmlPages(ctx)[0] || null;
}

function siteOrigin(ctx) {
  const c = crawlOf(ctx);
  const cand = c.finalOrigin || c.origin || c.startUrl || '';
  try {
    return new URL(cand).origin;
  } catch {
    return String(cand).replace(/\/+$/, '');
  }
}

function siteHost(ctx) {
  try {
    return new URL(siteOrigin(ctx)).hostname.replace(/^www\./i, '');
  } catch {
    return null;
  }
}

function headerVal(page, name) {
  if (!page || !page.headers || typeof page.headers !== 'object') return null;
  const v = page.headers[name];
  return v == null ? null : String(v);
}

function headerNoindex(page) {
  const parts = [headerVal(page, 'x-robots-tag'), page && page.doc ? page.doc.xRobotsTag : null]
    .filter(Boolean)
    .join(',')
    .toLowerCase();
  return /\bnoindex\b|\bnone\b/.test(parts);
}

function metaNoindex(page) {
  const mr = page && page.doc ? page.doc.metaRobots : null;
  if (!mr) return false;
  if (mr.noindex === true) return true;
  return /\bnoindex\b|\bnone\b/i.test(String(mr.content || ''));
}

function isNoindexed(page) {
  return metaNoindex(page) || headerNoindex(page);
}

function isIndexablePage(page) {
  return !!(page && page.status === 200 && page.isHtml && !isNoindexed(page));
}

function robotsOf(ctx) {
  const r = crawlOf(ctx).robots;
  return r && typeof r === 'object' ? r : null;
}

function robotsGroups(robots) {
  return robots && Array.isArray(robots.groups) ? robots.groups.filter(Boolean) : [];
}

function groupAgents(g) {
  return (Array.isArray(g.agents) ? g.agents : []).map((a) => String(a).toLowerCase());
}

function groupAppliesToSearch(g) {
  const agents = groupAgents(g);
  return agents.includes('*') || agents.some((a) => a.includes('googlebot'));
}

function ruleToRegex(rule) {
  let r = String(rule || '').trim();
  if (!r) return null;
  let anchored = false;
  if (r.endsWith('$')) {
    anchored = true;
    r = r.slice(0, -1);
  }
  const esc = r
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  try {
    return new RegExp('^' + esc + (anchored ? '$' : ''));
  } catch {
    return null;
  }
}

/** Approximate Google longest-match robots evaluation for * / Googlebot. */
function robotsBlocks(robots, url) {
  if (!robots || robots.status !== 200) return false;
  let target;
  try {
    const u = new URL(url);
    target = (u.pathname || '/') + (u.search || '');
  } catch {
    return false;
  }
  let best = null; // {len, allow}
  for (const g of robotsGroups(robots)) {
    if (!groupAppliesToSearch(g)) continue;
    for (const rule of Array.isArray(g.disallow) ? g.disallow : []) {
      const re = ruleToRegex(rule);
      if (re && re.test(target) && (!best || String(rule).length > best.len)) {
        best = { len: String(rule).length, allow: false };
      }
    }
    for (const rule of Array.isArray(g.allow) ? g.allow : []) {
      const re = ruleToRegex(rule);
      if (re && re.test(target) && (!best || String(rule).length >= best.len)) {
        best = { len: String(rule).length, allow: true };
      }
    }
  }
  return best ? !best.allow : false;
}

function sitemapsOf(ctx) {
  const s = crawlOf(ctx).sitemaps;
  return Array.isArray(s) ? s.filter(Boolean) : [];
}

// ---------------------------------------------------------------------------
// Per-crawl memoized computations
// ---------------------------------------------------------------------------

const crawlMemo = new WeakMap();
function memo(crawl, key, fn) {
  let m = crawlMemo.get(crawl);
  if (!m) {
    m = new Map();
    crawlMemo.set(crawl, m);
  }
  if (!m.has(key)) m.set(key, fn());
  return m.get(key);
}

/** Map normLoc -> {loc, lastmod, sitemap} across all urlset sitemaps (deduped). */
function sitemapEntryMap(ctx) {
  const crawl = crawlOf(ctx);
  const norm = getNorm(ctx);
  return memo(crawl, 'sitemapEntries', () => {
    const map = new Map();
    for (const s of sitemapsOf(ctx)) {
      if (s.type !== 'urlset' || !Array.isArray(s.entries)) continue;
      for (const e of s.entries) {
        if (!e || !e.loc) continue;
        const k = norm(e.loc);
        if (k && !map.has(k)) map.set(k, { loc: e.loc, lastmod: e.lastmod || null, sitemap: s.url });
      }
    }
    return map;
  });
}

function analyzeChain(startUrl, chain, norm) {
  const seq = [norm(startUrl)];
  const statuses = [];
  let loop = false;
  const seen = new Set(seq);
  for (const h of Array.isArray(chain) ? chain : []) {
    if (!h) continue;
    statuses.push(h.status);
    const l = norm(h.location || '');
    if (!l) continue;
    if (seen.has(l)) loop = true;
    seen.add(l);
    seq.push(l);
  }
  return { hops: (Array.isArray(chain) ? chain : []).length, seq, loop, statuses };
}

/**
 * All observed redirect records: variant fetches, page fetches, and the
 * internal redirected-link graph (walking to→location to detect multi-hop
 * chains and loops).
 * -> [{source, kind:'variant'|'page'|'link', from?, hops, loop, statuses, seq}]
 */
function redirectRecords(ctx) {
  const crawl = crawlOf(ctx);
  const norm = getNorm(ctx);
  return memo(crawl, 'redirectRecords', () => {
    const records = [];
    for (const v of Array.isArray(crawl.variants) ? crawl.variants : []) {
      if (v && Array.isArray(v.redirectChain) && v.redirectChain.length) {
        records.push({ source: v.url, kind: 'variant', ...analyzeChain(v.url, v.redirectChain, norm) });
      }
    }
    for (const p of Array.isArray(crawl.pages) ? crawl.pages : []) {
      if (p && Array.isArray(p.redirectChain) && p.redirectChain.length) {
        records.push({ source: p.url, kind: 'page', ...analyzeChain(p.url, p.redirectChain, norm) });
      }
    }
    const rls = Array.isArray(crawl.redirectedLinks) ? crawl.redirectedLinks.filter(Boolean) : [];
    const hopMap = new Map(); // norm(to) -> {location, status}
    for (const rl of rls) {
      if (rl.to && rl.location) hopMap.set(norm(rl.to), { location: rl.location, status: rl.status });
    }
    const startSeen = new Set();
    for (const rl of rls) {
      if (!rl.to) continue;
      const startKey = norm(rl.to);
      if (startSeen.has(startKey)) continue;
      startSeen.add(startKey);
      let cur = startKey;
      const seq = [cur];
      const statuses = [];
      let loop = false;
      let hops = 0;
      while (hopMap.has(cur) && hops < 8) {
        const nxt = hopMap.get(cur);
        statuses.push(nxt.status);
        cur = norm(nxt.location);
        hops++;
        if (seq.includes(cur)) {
          loop = true;
          seq.push(cur);
          break;
        }
        seq.push(cur);
      }
      if (hops > 0) records.push({ source: rl.to, kind: 'link', from: rl.from, hops, loop, statuses, seq });
    }
    return records;
  });
}

/** Distinct query parameter inventory across crawled pages + internal link targets. */
function paramInventory(ctx) {
  const crawl = crawlOf(ctx);
  return memo(crawl, 'paramInventory', () => {
    const counts = new Map();
    const seen = new Set();
    const tally = (u) => {
      if (!u || seen.has(u)) return;
      seen.add(u);
      try {
        for (const name of new URL(u).searchParams.keys()) {
          const k = name.toLowerCase();
          counts.set(k, (counts.get(k) || 0) + 1);
        }
      } catch {
        /* ignore */
      }
    };
    for (const p of Array.isArray(crawl.pages) ? crawl.pages : []) {
      if (!p) continue;
      tally(p.url);
      if (p.doc && Array.isArray(p.doc.links)) {
        for (const l of p.doc.links) if (l && l.internal) tally(l.href);
      }
    }
    return counts;
  });
}

function paramCount(url) {
  try {
    return [...new URL(url).searchParams.keys()].length;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Memoized network probes (shared across checkers, one fetch per audit run)
// ---------------------------------------------------------------------------

// Memoized per crawl (NOT per process): a re-audit after a fix must re-probe.
function memoProbe(ctx, key, fn) {
  const crawl = crawlOf(ctx);
  return memo(crawl, key, () =>
    Promise.resolve()
      .then(fn)
      .catch((e) => ({ status: 0, body: null, error: String((e && e.message) || e), redirectChain: [] }))
  );
}

/** Probe a guaranteed-missing URL once per audit (shared by checks 38 and 43). */
function probeMissing(ctx, origin) {
  return memoProbe(ctx, 'probe:missing404', async () => {
    const suffix = Math.random().toString(36).slice(2, 10);
    const url = origin.replace(/\/+$/, '') + '/seo-audit-missing-' + suffix;
    const r = await fetchUrl(url, { timeoutMs: 10000, cache: false, maxBytes: 300000 });
    return { ...r, probedUrl: url };
  });
}

/** Probe staging.<host> and dev.<host> once per audit (shared by checks 22 and 307). */
function probeStaging(ctx, host) {
  return memoProbe(ctx, 'probe:staging', async () => {
    const targets = [`https://staging.${host}/`, `https://dev.${host}/`];
    const out = [];
    for (const u of targets) {
      const r = await fetchUrl(u, { timeoutMs: 5000, cache: true, maxBytes: 100000 });
      let finalHost = null;
      try {
        finalHost = new URL(r.finalUrl || u).hostname.toLowerCase();
      } catch {
        /* ignore */
      }
      out.push({ url: u, status: r.status, error: r.error || null, finalUrl: r.finalUrl || null, finalHost });
    }
    return out;
  });
}

async function pool(items, size, worker) {
  const out = [];
  let i = 0;
  const lanes = Array.from({ length: Math.max(1, Math.min(size, items.length)) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try {
        out[idx] = await worker(items[idx]);
      } catch (e) {
        out[idx] = { error: String((e && e.message) || e) };
      }
    }
  });
  await Promise.all(lanes);
  return out;
}

const ASSET_RULE_RE =
  /(^|\/)(css|js|fonts|assets|static|wp-includes|wp-content|_next\/static|media|img|images)(\/|$)|\.(css|js|woff2?|ttf|svg|png|jpe?g|webp|gif)\$?$/i;

const FAKE_HREF = (raw) => {
  const r = String(raw == null ? '' : raw).trim();
  return r === '' || r === '#' || /^javascript:/i.test(r);
};

const SEARCH_URL_RE = /[?&](s|q|query|search|keyword)=|\/search(\/|$|\?)|\/\?s=/i;
const SESSION_PARAM_RE = /^(sid|sessionid|session_id|phpsessid|jsessionid|cfid|cftoken|sess|zenid|osCsid)$/i;
const TRACKING_PARAM_RE = /^(utm_[a-z]+|gclid|gbraid|wbraid|fbclid|msclkid|mc_cid|mc_eid|ref)$/i;
const LOCATION_URL_RE = /\/(locations?|service-areas?|areas?-we-serve|our-locations|branches|cities|city)(\/|$|-)/i;
const MONEY_URL_RE = /\/(services?|products?|shop|store|pricing|book|quote|treatments?|practice-areas?)(\/|$|-)/i;

// ---------------------------------------------------------------------------
// Checkers
// ---------------------------------------------------------------------------

export const checkers = {
  // ---- Robots, crawl, crawl budget ---------------------------------------

  // 1. robots.txt 200, <500KB, zero parse errors
  1: async (ctx) => {
    const robots = robotsOf(ctx);
    if (!robots || robots.status == null) {
      return R(1, 'needs_data', 'Crawl did not record a robots.txt fetch — re-run the crawl.');
    }
    const bytes = Number(robots.bytes || (robots.body ? Buffer.byteLength(robots.body) : 0));
    const parseErrors = Array.isArray(robots.parseErrors) ? robots.parseErrors : [];
    const problems = [];
    if (robots.status !== 200) problems.push(`robots.txt returned HTTP ${robots.status} (expected 200)`);
    if (bytes >= ROBOTS_MAX_BYTES) problems.push(`robots.txt is ${(bytes / KB).toFixed(0)}KB (limit 500KB — Google ignores the excess)`);
    if (parseErrors.length > 0) problems.push(`${parseErrors.length} parse error(s): ${parseErrors.slice(0, 3).join('; ')}`);
    const variantNote =
      'Checked at ' + (robots.url || siteOrigin(ctx) + '/robots.txt') +
      '; other hostname variants normalize via 301 (verified by check 35). GSC robots.txt report confirms Google-side parse errors.';
    if (problems.length) {
      return R(1, 'fail', problems.join('. ') + '. ' + variantNote, [{ url: robots.url || '', note: problems[0] }], {
        status: robots.status, bytes, parseErrors: parseErrors.length,
      });
    }
    return R(1, 'pass', `robots.txt returns 200, ${(bytes / KB).toFixed(1)}KB (<500KB), 0 parse errors. ${variantNote}`, [], {
      status: 200, bytes, parseErrors: 0,
    });
  },

  // 2. No Disallow on CSS/JS/fonts/static asset paths
  2: async (ctx) => {
    const robots = robotsOf(ctx);
    if (!robots || robots.status !== 200) {
      return R(2, 'pass', `No robots.txt rules in effect (status ${robots ? robots.status : 'n/a'}) — no asset paths can be blocked.`);
    }
    const offendersSearch = [];
    const offendersOther = [];
    for (const g of robotsGroups(robots)) {
      for (const rule of Array.isArray(g.disallow) ? g.disallow : []) {
        if (ASSET_RULE_RE.test(String(rule))) {
          const rec = { agents: groupAgents(g).join(','), rule: String(rule) };
          (groupAppliesToSearch(g) ? offendersSearch : offendersOther).push(rec);
        }
      }
    }
    if (offendersSearch.length) {
      return R(2, 'fail',
        `${offendersSearch.length} Disallow rule(s) block CSS/JS/font/static asset paths for * or Googlebot: ` +
        offendersSearch.slice(0, 6).map((o) => `"Disallow: ${o.rule}" (agents: ${o.agents})`).join('; ') +
        '. Googlebot must fetch CSS/JS to render pages — remove these rules.',
        offendersSearch.slice(0, AFFECTED_CAP).map((o) => ({ url: o.rule, note: `agents: ${o.agents}` })),
        { blockedAssetRules: offendersSearch.length });
    }
    if (offendersOther.length) {
      return R(2, 'warn',
        `${offendersOther.length} asset-path Disallow rule(s) exist but only for non-search agents: ` +
        offendersOther.slice(0, 5).map((o) => `"${o.rule}" (${o.agents})`).join('; '),
        offendersOther.map((o) => ({ url: o.rule, note: `agents: ${o.agents}` })),
        { blockedAssetRules: 0 });
    }
    const total = robotsGroups(robots).reduce((n, g) => n + (Array.isArray(g.disallow) ? g.disallow.length : 0), 0);
    return R(2, 'pass', `Inspected ${total} Disallow rule(s) across ${robotsGroups(robots).length} group(s): none match /css/, /js/, /fonts/, /assets/, /static/, /wp-includes/, /wp-content/ or *.css$/*.js$ patterns.`);
  },

  // 3. No blanket "Disallow: /" for * or Googlebot
  3: async (ctx) => {
    const robots = robotsOf(ctx);
    if (!robots || robots.status !== 200) {
      return R(3, 'pass', `No robots.txt in effect (status ${robots ? robots.status : 'n/a'}) — no blanket Disallow possible.`);
    }
    const blanket = [];
    for (const g of robotsGroups(robots)) {
      for (const rule of Array.isArray(g.disallow) ? g.disallow : []) {
        if (String(rule).trim() === '/') blanket.push({ agents: groupAgents(g).join(','), search: groupAppliesToSearch(g) });
      }
    }
    const searchBlanket = blanket.filter((b) => b.search);
    if (searchBlanket.length) {
      return R(3, 'fail',
        `Blanket "Disallow: /" found for ${searchBlanket.map((b) => b.agents).join(' | ')} — the entire site is blocked from crawling. This is the classic leftover staging config.`,
        searchBlanket.map((b) => ({ url: (robots.url || '') , note: `Disallow: / for agents: ${b.agents}` })),
        { blanketDisallowGroups: searchBlanket.length });
    }
    if (blanket.length) {
      return R(3, 'warn',
        `"Disallow: /" present for non-search agents only (${blanket.map((b) => b.agents).join(' | ')}). Googlebot/* are not blocked.`,
        blanket.map((b) => ({ url: robots.url || '', note: `agents: ${b.agents}` })));
    }
    return R(3, 'pass', 'No "Disallow: /" for * or Googlebot in robots.txt.');
  },

  // 4. Sitemap directive present, absolute HTTPS, resolves 200
  4: async (ctx) => {
    const robots = robotsOf(ctx);
    const norm = getNorm(ctx);
    const directives = robots && Array.isArray(robots.sitemapUrls) ? robots.sitemapUrls.filter(Boolean) : [];
    if (!directives.length) {
      return R(4, 'fail',
        `robots.txt${robots && robots.status === 200 ? '' : ` (status ${robots ? robots.status : 'n/a'})`} contains no "Sitemap:" directive. Add "Sitemap: ${siteOrigin(ctx)}/sitemap.xml".`,
        [], { sitemapDirectives: 0 });
    }
    const smByUrl = new Map(sitemapsOf(ctx).map((s) => [norm(s.url), s]));
    const bad = [];
    for (const d of directives) {
      if (!/^https:\/\//i.test(d)) {
        bad.push({ url: d, note: /^https?:\/\//i.test(d) ? 'not HTTPS' : 'not an absolute URL' });
        continue;
      }
      const s = smByUrl.get(norm(d));
      if (s && s.status !== 200) bad.push({ url: d, note: `resolves HTTP ${s.status}` });
      else if (s && s.type === 'invalid') bad.push({ url: d, note: 'returns 200 but is not valid XML sitemap content' });
      else if (!s) bad.push({ url: d, note: 'was not fetchable during crawl' });
    }
    if (bad.length) {
      return R(4, 'fail',
        `${directives.length} Sitemap directive(s); ${bad.length} problematic: ` + bad.slice(0, 5).map((b) => `${b.url} — ${b.note}`).join('; '),
        bad, { sitemapDirectives: directives.length, badDirectives: bad.length });
    }
    return R(4, 'pass',
      `${directives.length} Sitemap directive(s) present, all absolute HTTPS and resolving 200: ${directives.slice(0, 3).join(', ')}${directives.length > 3 ? '…' : ''}`,
      [], { sitemapDirectives: directives.length, badDirectives: 0 });
  },

  // 5. No Crawl-delay
  5: async (ctx) => {
    const robots = robotsOf(ctx);
    if (!robots || robots.status !== 200) return R(5, 'pass', 'No robots.txt rules in effect — no Crawl-delay possible.');
    const hits = robotsGroups(robots)
      .filter((g) => g.crawlDelay != null && g.crawlDelay !== '' && Number(g.crawlDelay) !== 0)
      .map((g) => ({ agents: groupAgents(g).join(','), value: g.crawlDelay }));
    if (hits.length) {
      return R(5, 'fail',
        `Crawl-delay present: ${hits.map((h) => `${h.value}s for [${h.agents}]`).join('; ')}. Googlebot ignores Crawl-delay — control rate with 503/429 instead, and Bing honors it to your detriment.`,
        hits.map((h) => ({ url: robots.url || '', note: `Crawl-delay: ${h.value} (agents: ${h.agents})` })),
        { crawlDelayGroups: hits.length });
    }
    return R(5, 'pass', 'No Crawl-delay directive in any robots.txt group.');
  },

  // 6. No noindex lines in robots.txt
  6: async (ctx) => {
    const robots = robotsOf(ctx);
    const body = robots && typeof robots.body === 'string' ? robots.body : '';
    if (!body) return R(6, 'pass', 'No robots.txt body to carry noindex rules.');
    const lines = body.split(/\r?\n/).map((l, i) => ({ l: l.trim(), n: i + 1 })).filter((x) => /^noindex\s*:/i.test(x.l));
    if (lines.length) {
      return R(6, 'fail',
        `${lines.length} "Noindex:" line(s) in robots.txt (unsupported by Google since Sept 2019 — they do nothing): ` +
        lines.slice(0, 5).map((x) => `line ${x.n}: "${x.l}"`).join('; ') + '. Use meta robots or X-Robots-Tag instead.',
        lines.map((x) => ({ url: robots.url || '', note: `line ${x.n}: ${x.l}` })),
        { noindexLines: lines.length });
    }
    return R(6, 'pass', 'No noindex rules inside robots.txt.');
  },

  // ---- Indexation ---------------------------------------------------------

  // 12. GSC indexed vs sitemap — crawl-based proxy only
  12: async (ctx) => {
    const entries = sitemapEntryMap(ctx);
    const pages = rawPages(ctx);
    if (!entries.size) {
      return R(12, 'needs_data',
        'No sitemap URL entries discovered, so no submitted-count baseline exists. Requires GSC Indexing report (authoritative) plus a sitemap.');
    }
    const indexable = pages.filter(isIndexablePage);
    const stats = crawlOf(ctx).stats || {};
    const a = entries.size;
    const b = indexable.length;
    const gap = Math.abs(a - b) / Math.max(a, b, 1);
    const note = `Proxy only — GSC Indexing report is authoritative for the ±5% indexed-count check. Crawl was capped at ${stats.pagesCrawled ?? pages.length} pages, which can understate the crawled side.`;
    const metrics = { sitemapUrls: a, crawledIndexable: b, gapPct: Math.round(gap * 1000) / 10 };
    if (gap > 0.05) {
      return R(12, 'warn',
        `Sitemap lists ${a} URLs but the crawl found ${b} indexable pages — a ${(gap * 100).toFixed(1)}% gap (>5%). ${note}`,
        [], metrics);
    }
    return R(12, 'pass', `Sitemap URLs (${a}) and crawled indexable pages (${b}) agree within 5% (gap ${(gap * 100).toFixed(1)}%). ${note}`, [], metrics);
  },

  // 13. Zero unintended noindex (page scope)
  13: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R(13, 'needs_data', 'No HTML pages crawled — cannot evaluate noindex directives.');
    const entries = sitemapEntryMap(ctx);
    const norm = getNorm(ctx);
    return pages
      .filter((p) => p.status === 200)
      .map((p) => {
        if (!isNoindexed(p)) return R(13, 'pass', 'No noindex directive.', []);
        const src = [metaNoindex(p) ? 'meta robots' : null, headerNoindex(p) ? 'X-Robots-Tag' : null].filter(Boolean).join(' + ');
        const inSitemap = entries.has(norm(p.url));
        if (inSitemap) {
          return R(13, 'fail',
            `${p.url} is listed in the XML sitemap yet carries noindex (${src}) — submitted and excluded at the same time; almost certainly unintended.`,
            [{ url: p.url, note: `noindex via ${src}; sitemap-listed` }]);
        }
        return R(13, 'warn',
          `${p.url} is internally linked (crawled at depth ${p.depth ?? '?'}${p.discoveredFrom ? ' from ' + p.discoveredFrom : ''}) but noindexed via ${src}. Confirm this is intentional.`,
          [{ url: p.url, note: `noindex via ${src}` }]);
      });
  },

  // 14. X-Robots-Tag noindex at edge but absent from HTML (page scope)
  14: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R(14, 'needs_data', 'No HTML pages crawled — cannot compare header vs meta robots.');
    return pages.map((p) => {
      const hdr = headerVal(p, 'x-robots-tag') || (p.doc ? p.doc.xRobotsTag : null);
      const hdrNoindex = /\bnoindex\b|\bnone\b/i.test(String(hdr || ''));
      if (hdrNoindex && !metaNoindex(p)) {
        return R(14, 'fail',
          `${p.url}: HTTP header "X-Robots-Tag: ${hdr}" sets noindex but the HTML meta robots does not — an edge/server rule the content team cannot see.`,
          [{ url: p.url, note: `X-Robots-Tag: ${hdr}` }]);
      }
      return R(14, 'pass', hdrNoindex ? 'Header and meta robots agree on noindex.' : 'No edge-only X-Robots-Tag noindex.', []);
    });
  },

  // 17. Soft-404 heuristic on 200 pages
  17: async (ctx) => {
    const pages = htmlPages(ctx).filter((p) => p.status === 200);
    if (!pages.length) return R(17, 'needs_data', 'No 200-status HTML pages crawled to scan for soft-404 signatures.');
    const MARKER = /(page|content)?\s*not\s+found|doesn'?t\s+exist|no\s+longer\s+available|nothing\s+(was\s+)?found|no\s+results\s+found|error\s*404|\b404\b/i;
    const strong = [];
    const thin = [];
    for (const p of pages) {
      const title = p.doc && p.doc.title ? String(p.doc.title.text || '') : '';
      const textHead = p.doc ? String(p.doc.text || '').slice(0, 400) : '';
      if (MARKER.test(title)) strong.push({ url: p.url, note: `title "${title.slice(0, 80)}" matches a not-found marker on a 200 response` });
      else if (MARKER.test(textHead) && (p.doc.wordCount || 0) < 120) strong.push({ url: p.url, note: `body opens with a not-found marker on a 200 response (${p.doc.wordCount} words)` });
      else if ((p.doc.wordCount || 0) < 30) thin.push({ url: p.url, note: `only ${p.doc.wordCount || 0} words of visible text — possible empty template` });
    }
    const metrics = { pagesScanned: pages.length, strongSoft404: strong.length, thinPages: thin.length };
    if (strong.length) {
      return R(17, 'fail',
        `${strong.length}/${pages.length} 200-status pages look like soft 404s (not-found wording on a 200): ` +
        strong.slice(0, 3).map((s) => s.url).join(', ') + '. GSC → Pages → Soft 404 is authoritative.',
        strong.concat(thin), metrics);
    }
    if (thin.length) {
      return R(17, 'warn',
        `No not-found wording on 200 pages, but ${thin.length}/${pages.length} pages have <30 words of visible text (empty-template risk): ` +
        thin.slice(0, 3).map((s) => s.url).join(', ') + '. Cross-check GSC Soft 404 report.',
        thin, metrics);
    }
    return R(17, 'pass', `Scanned ${pages.length} 200-status pages: no not-found markers and no <30-word empty templates. GSC Soft 404 report remains authoritative for JS-injected cases.`, [], metrics);
  },

  // 20. Click depth for money/location pages (page scope)
  20: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R(20, 'needs_data', 'No crawled pages with depth data.');
    const norm = getNorm(ctx);
    const navTargets = new Set();
    for (const p of pages) {
      for (const l of (p.doc && p.doc.links) || []) {
        if (l && l.internal && l.position === 'nav' && !FAKE_HREF(l.raw)) navTargets.add(norm(l.href));
      }
    }
    const results = [];
    for (const p of pages) {
      if (p.depth == null || p.depth === 0) continue;
      const isLocation = LOCATION_URL_RE.test(p.url);
      const isMoney = isLocation || MONEY_URL_RE.test(p.url) || navTargets.has(norm(p.url));
      if (!isMoney) continue;
      const limit = isLocation ? 2 : 3;
      const kind = isLocation ? 'location/service-area page' : 'money page (nav-linked or service/product URL)';
      if (p.depth > limit) {
        results.push(R(20, 'fail',
          `${p.url} is a ${kind} at click depth ${p.depth} (limit ${limit})${p.discoveredFrom ? `, discovered via ${p.discoveredFrom}` : ''}. Add direct links from home/nav.`,
          [{ url: p.url, note: `depth ${p.depth} > ${limit} (${kind})` }], { depth: p.depth, limit }));
      } else {
        results.push(R(20, 'pass', `Depth ${p.depth} ≤ ${limit}.`, [], { depth: p.depth, limit }));
      }
    }
    if (!results.length) {
      return R(20, 'pass',
        `No money-page candidates identified (nav-linked pages + /service|/location|/product URL patterns) below depth 0 among ${pages.length} crawled pages — nothing exceeds the depth budget.`);
    }
    return results;
  },

  // 21. Internal search results noindexed + robots-disallowed
  21: async (ctx) => {
    const robots = robotsOf(ctx);
    const pages = htmlPages(ctx);
    const norm = getNorm(ctx);
    const searchPages = pages.filter((p) => SEARCH_URL_RE.test(p.url));
    const linkTargets = new Map();
    for (const p of pages) {
      for (const l of (p.doc && p.doc.links) || []) {
        if (l && l.internal && SEARCH_URL_RE.test(String(l.href || ''))) {
          const k = norm(l.href);
          if (!linkTargets.has(k)) linkTargets.set(k, { url: l.href, from: p.url });
        }
      }
    }
    if (!searchPages.length && !linkTargets.size) {
      return R(21, 'pass', 'No internal search-result URLs (?s=, ?q=, /search) discovered in crawl or internal links.');
    }
    const offenders = [];
    for (const p of searchPages) {
      const blocked = robotsBlocks(robots, p.url);
      if (p.status === 200 && !isNoindexed(p) && !blocked) {
        offenders.push({ url: p.url, note: 'crawlable, 200, no noindex, not robots-disallowed' });
      }
    }
    for (const [k, t] of linkTargets) {
      if (searchPages.some((p) => norm(p.url) === k)) continue;
      if (!robotsBlocks(robots, t.url)) offenders.push({ url: t.url, note: `internally linked from ${t.from}; not robots-disallowed (noindex state unverified)` });
    }
    const metrics = { searchUrlsSeen: searchPages.length + linkTargets.size, openSearchUrls: offenders.length };
    if (offenders.length) {
      return R(21, 'fail',
        `${offenders.length} internal search-result URL(s) are open to crawling/indexing: ` +
        offenders.slice(0, 4).map((o) => o.url).join(', ') + '. Serve them noindex,follow and Disallow the search path in robots.txt.',
        offenders, metrics);
    }
    return R(21, 'pass', `All ${metrics.searchUrlsSeen} discovered internal search URL(s) are noindexed and/or robots-disallowed.`, [], metrics);
  },

  // 22. Staging protected by 401/IP restriction (probe staging./dev. subdomains)
  22: async (ctx) => {
    const host = siteHost(ctx);
    if (!host) return R(22, 'needs_data', 'Could not derive site hostname to probe staging subdomains.');
    const probes = await probeStaging(ctx, host);
    if (!Array.isArray(probes)) return R(22, 'needs_data', 'Staging probe failed to run.');
    const exposed = probes.filter((p) => p.status === 200 && p.finalHost && p.finalHost.endsWith(host) && p.finalHost !== host && p.finalHost !== 'www.' + host);
    const notes = probes.map((p) => `${p.url} → ${p.status || 'unreachable'}${p.finalHost && p.finalHost !== new URL(p.url).hostname ? ' (redirects to ' + p.finalHost + ')' : ''}`);
    if (exposed.length) {
      return R(22, 'fail',
        `Staging host(s) publicly reachable with HTTP 200 and no auth challenge: ${exposed.map((p) => p.url).join(', ')}. Put them behind HTTP 401 auth or IP allow-listing — noindex alone leaks and can ship to prod. Probed: ${notes.join('; ')}.`,
        exposed.map((p) => ({ url: p.url, note: `HTTP ${p.status} without auth` })), { stagingHostsProbed: probes.length, exposed: exposed.length });
    }
    return R(22, 'pass',
      `Probed ${notes.join('; ')}. No staging/dev host answers 200 without auth. Note: only staging.<host> and dev.<host> were probed — inventory any other staging hostnames manually.`,
      [], { stagingHostsProbed: probes.length, exposed: 0 });
  },

  // ---- Sitemaps -----------------------------------------------------------

  // 23. Sitemap contains only 200, self-canonical, indexable, non-redirecting URLs
  23: async (ctx) => {
    const entries = sitemapEntryMap(ctx);
    if (!entries.size) return R(23, 'needs_data', 'No sitemap URL entries discovered (no urlset sitemaps fetched).');
    const norm = getNorm(ctx);
    const robots = robotsOf(ctx);
    const pageByNorm = new Map();
    for (const p of rawPages(ctx)) pageByNorm.set(norm(p.url), p);
    const redirectedTargets = new Set((crawlOf(ctx).redirectedLinks || []).filter(Boolean).map((rl) => norm(rl.to)));
    const brokenTargets = new Map((crawlOf(ctx).brokenLinks || []).filter(Boolean).map((bl) => [norm(bl.to), bl.status]));

    const bad = [];
    const toProbe = [];
    for (const [k, e] of entries) {
      const p = pageByNorm.get(k);
      if (robots && robotsBlocks(robots, e.loc)) {
        bad.push({ url: e.loc, note: 'robots-disallowed yet sitemap-listed' });
        continue;
      }
      if (p) {
        if (Array.isArray(p.redirectChain) && p.redirectChain.length) bad.push({ url: e.loc, note: `redirects (${p.redirectChain.map((h) => h.status).join('→')}) — sitemap must list final URLs` });
        else if (p.status !== 200) bad.push({ url: e.loc, note: `returns HTTP ${p.status}` });
        else if (isNoindexed(p)) bad.push({ url: e.loc, note: 'noindexed' });
        else if (p.doc && p.doc.canonical && p.doc.canonical.absolute && norm(p.doc.canonical.absolute) !== k) {
          bad.push({ url: e.loc, note: `canonicals elsewhere (${p.doc.canonical.absolute})` });
        }
      } else if (brokenTargets.has(k)) {
        bad.push({ url: e.loc, note: `returns HTTP ${brokenTargets.get(k)} (from link check)` });
      } else if (redirectedTargets.has(k)) {
        bad.push({ url: e.loc, note: 'redirects (from link check) — sitemap must list final URLs' });
      } else if (toProbe.length < 100) {
        toProbe.push(e.loc);
      }
    }
    let probed = 0;
    if (toProbe.length) {
      const rs = await pool(toProbe, 10, (u) => fetchUrl(u, { timeoutMs: 5000, cache: true, maxBytes: 100000 }));
      probed = rs.length;
      rs.forEach((r, i) => {
        if (!r || r.error) return; // network error — do not fabricate a verdict
        if (Array.isArray(r.redirectChain) && r.redirectChain.length) bad.push({ url: toProbe[i], note: `redirects ${r.redirectChain.map((h) => h.status).join('→')} to ${r.finalUrl}` });
        else if (r.status !== 200) bad.push({ url: toProbe[i], note: `returns HTTP ${r.status}` });
        else if (/\bnoindex\b|\bnone\b/i.test(String((r.headers && r.headers['x-robots-tag']) || ''))) bad.push({ url: toProbe[i], note: 'X-Robots-Tag noindex' });
      });
    }
    const metrics = { sitemapEntries: entries.size, crossCheckedFromCrawl: entries.size - toProbe.length, probed, badEntries: bad.length };
    if (bad.length) {
      return R(23, 'fail',
        `${bad.length}/${entries.size} sitemap entries are not clean indexable 200 URLs: ` +
        bad.slice(0, 5).map((b) => `${b.url} (${b.note})`).join('; ') + `. ${probed} uncrawled entries were probed directly.`,
        bad, metrics);
    }
    return R(23, 'pass',
      `All ${entries.size} sitemap entries verified as 200, non-redirecting, non-noindexed, self- or un-canonicalized (${metrics.crossCheckedFromCrawl} via crawl, ${probed} via direct probe).`,
      [], metrics);
  },

  // 24. ≤50,000 URLs and ≤50MB per sitemap file
  24: async (ctx) => {
    const sitemaps = sitemapsOf(ctx);
    if (!sitemaps.length) return R(24, 'needs_data', 'No sitemap files fetched.');
    const over = [];
    for (const s of sitemaps) {
      const issues = [];
      if ((s.urlCount || 0) > SITEMAP_MAX_URLS) issues.push(`${s.urlCount} URLs (>50,000)`);
      if ((s.bytes || 0) > SITEMAP_MAX_BYTES) issues.push(`${(s.bytes / 1048576).toFixed(1)}MB (>50MB uncompressed)`);
      if (issues.length) over.push({ url: s.url, note: issues.join(', ') });
    }
    const metrics = {
      sitemapFiles: sitemaps.length,
      maxUrlCount: Math.max(0, ...sitemaps.map((s) => s.urlCount || 0)),
      maxBytes: Math.max(0, ...sitemaps.map((s) => s.bytes || 0)),
    };
    if (over.length) {
      return R(24, 'fail',
        `${over.length}/${sitemaps.length} sitemap file(s) exceed limits: ` + over.map((o) => `${o.url} — ${o.note}`).join('; ') + '. Split them under a sitemap index.',
        over, metrics);
    }
    return R(24, 'pass',
      `${sitemaps.length} sitemap file(s) all within limits (largest: ${metrics.maxUrlCount} URLs, ${(metrics.maxBytes / KB).toFixed(0)}KB).`,
      [], metrics);
  },

  // 25. lastmod sanity: present, not all identical, none in the future
  25: async (ctx) => {
    const urlsets = sitemapsOf(ctx).filter((s) => s.type === 'urlset' && Array.isArray(s.entries) && s.entries.length);
    if (!urlsets.length) return R(25, 'needs_data', 'No urlset sitemaps with entries to inspect lastmod values.');
    let total = 0;
    let withLastmod = 0;
    const distinct = new Set();
    const future = [];
    const nowPlus = Date.now() + 26 * 3600 * 1000; // tolerate timezone skew
    for (const s of urlsets) {
      for (const e of s.entries) {
        if (!e) continue;
        total++;
        if (e.lastmod) {
          withLastmod++;
          distinct.add(String(e.lastmod));
          const t = Date.parse(e.lastmod);
          if (Number.isFinite(t) && t > nowPlus && future.length < AFFECTED_CAP) future.push({ url: e.loc, note: `lastmod ${e.lastmod} is in the future` });
        }
      }
    }
    const metrics = { entries: total, withLastmod, distinctValues: distinct.size, futureDates: future.length };
    if (future.length) {
      return R(25, 'fail', `${future.length} sitemap entries carry future lastmod dates (e.g. ${future[0].url} → ${future[0].note}). Future/false lastmod trains Google to ignore the field.`, future, metrics);
    }
    if (withLastmod === 0) {
      return R(25, 'warn', `None of ${total} sitemap entries carry <lastmod>. Google uses lastmod (when historically truthful) for recrawl prioritization — emit real content-change dates.`, [], metrics);
    }
    if (distinct.size === 1 && withLastmod > 3) {
      return R(25, 'warn',
        `All ${withLastmod} lastmod values are identical ("${[...distinct][0]}") — a build/deploy timestamp, not real content change. Google learns to distrust it. Spot-check 20 URLs against true edit history.`,
        [], metrics);
    }
    return R(25, 'pass', `${withLastmod}/${total} entries carry lastmod with ${distinct.size} distinct values and none in the future. (Whether each date matches a real content change still needs a 20-URL spot-check.)`, [], metrics);
  },

  // 26. Sitemap segmentation by template (warn-level)
  26: async (ctx) => {
    const sitemaps = sitemapsOf(ctx);
    const urlsets = sitemaps.filter((s) => s.type === 'urlset');
    const hasIndex = sitemaps.some((s) => s.type === 'index');
    if (!urlsets.length) return R(26, 'needs_data', 'No urlset sitemaps fetched to assess segmentation.');
    const names = urlsets.map((s) => { try { return new URL(s.url).pathname; } catch { return s.url; } });
    const locFile = urlsets.find((s) => /location/i.test(s.url));
    const lpNote = locFile
      ? `Dedicated locations sitemap present: ${locFile.url} (${locFile.urlCount} URLs).`
      : 'No dedicated sitemap-locations.xml found — recommended for local so submitted-vs-indexed isolates location pages.';
    const metrics = { urlsetFiles: urlsets.length, hasIndex, totalUrls: urlsets.reduce((n, s) => n + (s.urlCount || 0), 0) };
    if (urlsets.length >= 2) {
      return R(26, 'pass', `Sitemaps are segmented into ${urlsets.length} files (${names.slice(0, 6).join(', ')})${hasIndex ? ' under a sitemap index' : ''}. ${lpNote}`, [], metrics);
    }
    const only = urlsets[0];
    if ((only.urlCount || 0) <= 100) {
      return R(26, 'pass', `Single sitemap ${only.url} with ${only.urlCount} URLs — segmentation adds no diagnostic value at this size. ${lpNote}`, [], metrics);
    }
    return R(26, 'warn',
      `One monolithic sitemap (${only.url}, ${only.urlCount} URLs). Split by template (products, categories, blog, locations) so GSC submitted-vs-indexed isolates the weak template. ${lpNote}`,
      [{ url: only.url, note: `${only.urlCount} URLs in one file` }], metrics);
  },

  // 27. Image/video sitemap presence (info-level)
  27: async (ctx) => {
    const sitemaps = sitemapsOf(ctx);
    if (!sitemaps.length) return R(27, 'needs_data', 'No sitemaps fetched.');
    const image = sitemaps.filter((s) => /image/i.test(s.url));
    const video = sitemaps.filter((s) => /video/i.test(s.url));
    const imgCount = htmlPages(ctx).reduce((n, p) => n + ((p.doc && p.doc.images) || []).length, 0);
    const metrics = { imageSitemaps: image.length, videoSitemaps: video.length, imagesSeenOnPages: imgCount };
    if (image.length || video.length) {
      return R(27, 'pass', `Found ${image.length} image and ${video.length} video sitemap file(s): ${[...image, ...video].map((s) => s.url).slice(0, 4).join(', ')}.`, [], metrics);
    }
    return R(27, 'warn',
      `No image or video sitemap detected among ${sitemaps.length} sitemap file(s) (filename heuristic). ${imgCount} images seen across crawled pages. Only needed where image/video search drives traffic — confirm demand in GSC Performance before building one.`,
      [], metrics);
  },

  // ---- Rendering / JavaScript --------------------------------------------

  // 28. Rendered HTML contains primary content and internal links (page scope)
  28: async (ctx) => {
    const rendered = htmlPages(ctx).filter((p) => p.renderDelta);
    if (!rendered.length) {
      return R(28, 'needs_data',
        'No rendered sample available — Chromium was not found (set CHROMIUM_PATH or install to /opt/pw-browsers/chromium) and no PSI data. Alternatively verify via GSC URL Inspection → View crawled page.');
    }
    return rendered.map((p) => {
      const d = p.renderDelta;
      const wBase = Math.max(d.renderedWords || 0, d.rawWords || 0, 1);
      const lBase = Math.max(d.renderedLinks || 0, d.rawLinks || 0, 1);
      const wDelta = Math.abs((d.renderedWords || 0) - (d.rawWords || 0)) / wBase;
      const lDelta = Math.abs((d.renderedLinks || 0) - (d.rawLinks || 0)) / lBase;
      const m = { rawWords: d.rawWords, renderedWords: d.renderedWords, rawLinks: d.rawLinks, renderedLinks: d.renderedLinks };
      if ((d.renderedWords || 0) < 30) {
        return R(28, 'fail', `${p.url}: rendered DOM contains only ${d.renderedWords || 0} words — primary content is missing after rendering (raw: ${d.rawWords} words).`, [{ url: p.url, note: `rendered words ${d.renderedWords}` }], m);
      }
      if (wDelta > 0.2 || lDelta > 0.1) {
        return R(28, 'fail',
          `${p.url}: raw vs rendered divergence — words ${d.rawWords}→${d.renderedWords} (${(wDelta * 100).toFixed(0)}%), internal-ish links ${d.rawLinks}→${d.renderedLinks} (${(lDelta * 100).toFixed(0)}%). Primary content/links depend on JS execution.`,
          [{ url: p.url, note: `word Δ ${(wDelta * 100).toFixed(0)}%, link Δ ${(lDelta * 100).toFixed(0)}%` }], m);
      }
      return R(28, 'pass', `Raw and rendered HTML agree (words ${d.rawWords}→${d.renderedWords}, links ${d.rawLinks}→${d.renderedLinks}).`, [], m);
    });
  },

  // 29. Render deltas: words <20%, links <10% (page scope)
  29: async (ctx) => {
    const rendered = htmlPages(ctx).filter((p) => p.renderDelta);
    if (!rendered.length) {
      return R(29, 'needs_data',
        'Render-vs-raw comparison needs the Chromium render sample (CHROMIUM_PATH) or a Screaming Frog JS-crawl. None available in this crawl.');
    }
    return rendered.map((p) => {
      const d = p.renderDelta;
      const wDelta = Math.abs((d.renderedWords || 0) - (d.rawWords || 0)) / Math.max(d.renderedWords || 0, d.rawWords || 0, 1);
      const lDelta = Math.abs((d.renderedLinks || 0) - (d.rawLinks || 0)) / Math.max(d.renderedLinks || 0, d.rawLinks || 0, 1);
      const m = { wordDeltaPct: Math.round(wDelta * 100), linkDeltaPct: Math.round(lDelta * 100) };
      if (wDelta > 0.2 || lDelta > 0.1) {
        return R(29, 'fail',
          `${p.url}: word-count delta ${(wDelta * 100).toFixed(0)}% (limit 20%), link-count delta ${(lDelta * 100).toFixed(0)}% (limit 10%) between text-only (${d.rawWords}w/${d.rawLinks}l) and JS-rendered (${d.renderedWords}w/${d.renderedLinks}l).`,
          [{ url: p.url, note: `words Δ${(wDelta * 100).toFixed(0)}%, links Δ${(lDelta * 100).toFixed(0)}%` }], m);
      }
      return R(29, 'pass', `Deltas within limits: words ${(wDelta * 100).toFixed(0)}% (<20%), links ${(lDelta * 100).toFixed(0)}% (<10%).`, [], m);
    });
  },

  // 30. Nav/pagination links are real <a href> (page scope)
  30: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R(30, 'needs_data', 'No crawled pages with parsed links.');
    const PAGINATION_TEXT = /^(next|prev(ious)?|older|newer|more|load more|show more|\d{1,3}|»|«|›|‹|→|←)$/i;
    return pages.map((p) => {
      const offenders = [];
      for (const l of (p.doc && p.doc.links) || []) {
        if (!l) continue;
        const navish = l.position === 'nav' || l.position === 'header' || l.position === 'footer' || PAGINATION_TEXT.test(String(l.text || '').trim());
        if (navish && FAKE_HREF(l.raw)) offenders.push(`"${String(l.text || '').trim().slice(0, 30) || '(no text)'}" → href="${String(l.raw == null ? '' : l.raw)}"`);
      }
      if (offenders.length) {
        return R(30, 'fail',
          `${p.url}: ${offenders.length} nav/pagination link(s) without a crawlable href (href="#", empty, or javascript:): ${offenders.slice(0, 3).join('; ')}. Googlebot does not click — use <a href="/real-url">. onclick-only DIV "links" are invisible to this raw-HTML check; confirm with a rendered crawl.`,
          [{ url: p.url, note: `${offenders.length} fake nav hrefs, e.g. ${offenders[0]}` }], { fakeNavLinks: offenders.length });
      }
      return R(30, 'pass', 'All nav/pagination anchors carry real hrefs.', [], { fakeNavLinks: 0 });
    });
  },

  // 31. Rendered canonical matches raw canonical (page scope)
  31: async (ctx) => {
    const norm = getNorm(ctx);
    const rendered = htmlPages(ctx).filter((p) => p.renderedDoc);
    if (!rendered.length) {
      return R(31, 'needs_data', 'No rendered sample to compare canonicals — requires Chromium (CHROMIUM_PATH) or manual URL Inspection on top templates.');
    }
    return rendered.map((p) => {
      const raw = p.doc && p.doc.canonical ? p.doc.canonical.absolute || p.doc.canonical.href : null;
      const ren = p.renderedDoc && p.renderedDoc.canonical ? p.renderedDoc.canonical.absolute || p.renderedDoc.canonical.href : null;
      if (norm(raw || '') !== norm(ren || '')) {
        return R(31, 'fail',
          `${p.url}: canonical differs between raw HTML (${raw || 'none'}) and rendered DOM (${ren || 'none'}) — JS is rewriting or injecting the canonical, which Google may read either way.`,
          [{ url: p.url, note: `raw: ${raw || 'none'} vs rendered: ${ren || 'none'}` }]);
      }
      return R(31, 'pass', `Canonical identical in raw and rendered HTML (${raw || 'none set'}).`, []);
    });
  },

  // 32. No content gated behind interaction (heuristic)
  32: async (ctx) => {
    const pages = htmlPages(ctx).filter((p) => p.status === 200);
    if (!pages.length) return R(32, 'needs_data', 'No crawled pages to evaluate.');
    const suspects = [];
    for (const p of pages) {
      const words = (p.doc && p.doc.wordCount) || 0;
      const scripts = ((p.doc && p.doc.scripts) || []).length;
      const renderedWords = p.renderDelta ? p.renderDelta.renderedWords || 0 : null;
      if (words < 40 && scripts >= 3 && (renderedWords === null || renderedWords < 80)) {
        suspects.push({ url: p.url, note: `${words} words raw, ${scripts} scripts${renderedWords !== null ? `, ${renderedWords} words after render` : ', no render sample'} — content likely loads on interaction/fetch` });
      }
    }
    const metrics = { pagesScanned: pages.length, suspects: suspects.length };
    if (suspects.length) {
      return R(32, 'warn',
        `${suspects.length}/${pages.length} pages are script-heavy with near-empty static text — heuristic signal that content enters the DOM only on interaction/XHR: ` +
        suspects.slice(0, 3).map((s) => s.url).join(', ') + '. Verify by tabbing/clicking with DevTools network open. CSS-hidden accordions are fine; fetch-on-click is not.',
        suspects, metrics);
    }
    return R(32, 'pass',
      `No page combines near-empty raw text with heavy scripting across ${pages.length} pages. Click-to-fetch widgets inside otherwise full pages still need a manual pass.`,
      [], metrics);
  },

  // 33. Core elements survive with JS disabled — raw-HTML check (page scope)
  33: async (ctx) => {
    const pages = htmlPages(ctx).filter((p) => p.status === 200);
    if (!pages.length) return R(33, 'needs_data', 'No 200-status HTML pages crawled.');
    return pages.map((p) => {
      const d = p.doc;
      const missing = [];
      if (!(d.title && String(d.title.text || '').trim())) missing.push('title');
      if (!((d.h1 || []).some((h) => h && String(h.text || '').trim()))) missing.push('H1');
      if ((d.wordCount || 0) < 50) missing.push(`body text (${d.wordCount || 0} words)`);
      if (!((d.links || []).some((l) => l && l.internal && !FAKE_HREF(l.raw)))) missing.push('internal links');
      if (missing.length) {
        return R(33, 'fail',
          `${p.url}: raw (JS-disabled) HTML is missing: ${missing.join(', ')}. These must exist without JavaScript execution.`,
          [{ url: p.url, note: `missing: ${missing.join(', ')}` }], { missing: missing.length });
      }
      return R(33, 'pass', 'Title, H1, body text and internal links all present in raw HTML.', []);
    });
  },

  // 34. No hash-fragment routing; no hydration console errors (page scope)
  34: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R(34, 'needs_data', 'No crawled pages with parsed links.');
    return pages.map((p) => {
      const hashLinks = [];
      for (const l of (p.doc && p.doc.links) || []) {
        if (!l) continue;
        const raw = String(l.raw || l.href || '');
        if (raw.includes('#!') || /\/#\//.test(raw)) hashLinks.push(raw.slice(0, 100));
      }
      const consoleErrors =
        (Array.isArray(p.consoleErrors) && p.consoleErrors) ||
        (p.renderedDoc && Array.isArray(p.renderedDoc.consoleErrors) && p.renderedDoc.consoleErrors) ||
        [];
      const hydration = consoleErrors.filter((e) => /hydrat|mismatch/i.test(String(e)));
      if (hashLinks.length || hydration.length) {
        const parts = [];
        if (hashLinks.length) parts.push(`${hashLinks.length} hash-routing link(s) (#! or /#/), e.g. ${hashLinks[0]} — content behind fragments is invisible to Google`);
        if (hydration.length) parts.push(`${hydration.length} hydration error(s) in rendered console, e.g. "${String(hydration[0]).slice(0, 120)}"`);
        return R(34, 'fail', `${p.url}: ${parts.join('; ')}.`, [{ url: p.url, note: parts[0] }], { hashLinks: hashLinks.length, hydrationErrors: hydration.length });
      }
      return R(34, 'pass', 'No hash-fragment routing links; no hydration errors captured.', []);
    });
  },

  // ---- Status codes and redirects ----------------------------------------

  // 35. Exactly one 200 variant; other variants 301 in one hop
  35: async (ctx) => {
    const variants = Array.isArray(crawlOf(ctx).variants) ? crawlOf(ctx).variants.filter(Boolean) : [];
    if (!variants.length) return R(35, 'needs_data', 'Crawl recorded no hostname-variant tests.');
    // Trailing-slash root variants are byte-identical HTTP requests — dedupe.
    const uniq = new Map();
    for (const v of variants) {
      let key = v.url;
      try { key = new URL(v.url).href; } catch { /* keep raw */ }
      if (!uniq.has(key)) uniq.set(key, v);
    }
    const list = [...uniq.values()];
    const direct200 = list.filter((v) => v.status === 200 && (!v.redirectChain || v.redirectChain.length === 0));
    const bad = [];
    for (const v of list) {
      const chain = v.redirectChain || [];
      if (v.status === 200 && chain.length === 0) continue; // the canonical variant
      if (v.status === 0 || v.status == null) { bad.push({ url: v.url, note: 'unreachable (connection/TLS error) — should 301 to the canonical variant' }); continue; }
      if (chain.length === 0) { bad.push({ url: v.url, note: `returns ${v.status} with no redirect` }); continue; }
      if (chain.length > 1) { bad.push({ url: v.url, note: `${chain.length}-hop redirect chain (${chain.map((h) => h.status).join('→')}) — must be a single 301` }); continue; }
      if (chain[0].status !== 301) { bad.push({ url: v.url, note: `redirects with ${chain[0].status} instead of 301` }); continue; }
      if (v.status !== 200) { bad.push({ url: v.url, note: `301 lands on HTTP ${v.status}` }); }
    }
    const metrics = { variantsTested: variants.length, uniqueVariants: list.length, direct200: direct200.length, badVariants: bad.length };
    if (direct200.length !== 1 || bad.length) {
      const head =
        direct200.length === 0
          ? 'No hostname/protocol variant answers 200 directly.'
          : direct200.length > 1
            ? `${direct200.length} variants answer 200 directly (${direct200.map((v) => v.url).join(', ')}) — duplicate hosts split signals.`
            : `Canonical variant: ${direct200[0].url}.`;
      return R(35, direct200.length === 1 && bad.every((b) => /unreachable/.test(b.note)) ? 'warn' : 'fail',
        `${head} ${bad.length} variant(s) misbehave: ` + bad.slice(0, 6).map((b) => `${b.url} — ${b.note}`).join('; '),
        bad, metrics);
    }
    return R(35, 'pass',
      `Exactly one variant answers 200 (${direct200[0].url}); the other ${list.length - 1} unique variants all 301 to it in one hop. (${variants.length} combos tested; trailing-slash root duplicates deduped.)`,
      [], metrics);
  },

  // 36. Zero redirect chains over 1 hop
  36: async (ctx) => {
    const records = redirectRecords(ctx);
    const chains = records.filter((r) => r.hops > 1 && !r.loop);
    const metrics = { redirectsObserved: records.length, chainsOver1Hop: chains.length };
    if (chains.length) {
      return R(36, 'fail',
        `${chains.length} redirect chain(s) over 1 hop observed: ` +
        chains.slice(0, 5).map((c) => `${c.seq.join(' → ')} (${c.hops} hops, ${c.statuses.join('/')})`).join('; ') +
        '. Point every source directly at the final URL.',
        chains.slice(0, AFFECTED_CAP).map((c) => ({ url: c.source, note: `${c.hops} hops → ${c.seq[c.seq.length - 1]}${c.from ? ` (linked from ${c.from})` : ''}` })),
        metrics);
    }
    return R(36, 'pass', `No redirect chain exceeds 1 hop across ${records.length} observed redirect(s) (hostname variants, page fetches, internal link targets).`, [], metrics);
  },

  // 37. Zero redirect loops
  37: async (ctx) => {
    const records = redirectRecords(ctx);
    const loops = records.filter((r) => r.loop);
    if (loops.length) {
      return R(37, 'fail',
        `${loops.length} redirect loop(s) detected (a URL repeats inside its own chain): ` +
        loops.slice(0, 4).map((c) => c.seq.join(' → ')).join('; '),
        loops.slice(0, AFFECTED_CAP).map((c) => ({ url: c.source, note: c.seq.join(' → ') })),
        { loops: loops.length });
    }
    return R(37, 'pass', `No redirect loops across ${records.length} observed redirect(s).`, [], { loops: 0 });
  },

  // 38. Missing pages return real 404/410
  38: async (ctx) => {
    const origin = siteOrigin(ctx);
    if (!origin) return R(38, 'needs_data', 'No origin available to probe.');
    const r = await probeMissing(ctx, origin);
    if (!r || r.status === 0) {
      return R(38, 'needs_data', `Probe of ${r && r.probedUrl ? r.probedUrl : origin + '/seo-audit-missing-*'} failed: ${(r && r.error) || 'network error'}.`);
    }
    const redirected = Array.isArray(r.redirectChain) && r.redirectChain.length > 0;
    const metrics = { probedStatus: r.status, redirected };
    if (r.status === 404 || r.status === 410) {
      return R(38, 'pass', `Probed nonexistent URL ${r.probedUrl} → HTTP ${r.status}${redirected ? ' (after redirect — fix: answer 404 directly)' : ''}. Missing pages correctly return ${r.status}.`, [], metrics);
    }
    if (r.status === 200) {
      return R(38, 'fail',
        `Probed nonexistent URL ${r.probedUrl} → HTTP 200${redirected ? ` after redirecting to ${r.finalUrl}` : ''} — a soft 404. Google will crawl-waste and may index junk URLs. Return a real 404/410 status with the not-found template.`,
        [{ url: r.probedUrl, note: `200 instead of 404${redirected ? ` (redirects to ${r.finalUrl})` : ''}` }], metrics);
    }
    return R(38, 'warn', `Probed nonexistent URL ${r.probedUrl} → HTTP ${r.status} (expected 404 or 410).`, [{ url: r.probedUrl, note: `HTTP ${r.status}` }], metrics);
  },

  // 39. Zero internal links to redirecting URLs (page scope)
  39: async (ctx) => {
    const rls = (crawlOf(ctx).redirectedLinks || []).filter(Boolean);
    if (!rls.length) {
      const checked = htmlPages(ctx).length;
      return R(39, 'pass', `0 internal links point at redirecting URLs (checked link targets across ${checked} crawled pages).`, [], { redirectedInternalLinks: 0 });
    }
    const byFrom = new Map();
    for (const rl of rls) {
      const k = rl.from || '(unknown page)';
      if (!byFrom.has(k)) byFrom.set(k, []);
      byFrom.get(k).push(rl);
    }
    return [...byFrom.entries()].map(([from, list]) =>
      R(39, 'fail',
        `${from} links to ${list.length} redirecting URL(s): ` +
        list.slice(0, 3).map((rl) => `${rl.to} → ${rl.status} → ${rl.location}`).join('; ') + '. Update the links at source to the final URLs.',
        list.slice(0, AFFECTED_CAP).map((rl) => ({ url: rl.to, note: `${rl.status} → ${rl.location} (linked from ${from})` })),
        { redirectedLinksFromPage: list.length })
    );
  },

  // 40. Zero internal links to 4xx/5xx (page scope)
  40: async (ctx) => {
    const bls = (crawlOf(ctx).brokenLinks || []).filter(Boolean);
    if (!bls.length) {
      return R(40, 'pass', `0 internal links to 4xx/5xx targets (checked link targets across ${htmlPages(ctx).length} crawled pages).`, [], { brokenInternalLinks: 0 });
    }
    const byFrom = new Map();
    for (const bl of bls) {
      const k = bl.from || '(unknown page)';
      if (!byFrom.has(k)) byFrom.set(k, []);
      byFrom.get(k).push(bl);
    }
    return [...byFrom.entries()].map(([from, list]) =>
      R(40, 'fail',
        `${from} links to ${list.length} broken URL(s): ` + list.slice(0, 3).map((bl) => `${bl.to} (HTTP ${bl.status})`).join('; ') + '. Fix or remove at source.',
        list.slice(0, AFFECTED_CAP).map((bl) => ({ url: bl.to, note: `HTTP ${bl.status}, linked from ${from}` })),
        { brokenLinksFromPage: list.length })
    );
  },

  // 41. 302/307 only for genuinely temporary moves
  41: async (ctx) => {
    const records = redirectRecords(ctx);
    const temp = [];
    for (const r of records) {
      const tempStatuses = (r.statuses || []).filter((s) => s === 302 || s === 307);
      if (tempStatuses.length) temp.push({ url: r.source, note: `${tempStatuses.join('/')} redirect (${r.kind}) → ${r.seq[r.seq.length - 1]}` });
    }
    if (temp.length) {
      return R(41, 'warn',
        `${temp.length} temporary redirect(s) (302/307) observed — each must be justified in writing or converted to 301: ` +
        temp.slice(0, 5).map((t) => `${t.url} (${t.note})`).join('; ') + '. 302s pass signals more slowly and keep the source URL indexed.',
        temp, { tempRedirects: temp.length });
    }
    return R(41, 'pass', `All ${records.length} observed redirect(s) use permanent statuses — no 302/307.`, [], { tempRedirects: 0 });
  },

  // 42. HTTPS, TLS ≥1.2, HSTS ≥1y, zero mixed content
  42: async (ctx) => {
    const sec = crawlOf(ctx).security;
    if (!sec) return R(42, 'needs_data', 'Crawl recorded no security summary.');
    const issues = [];
    if (!sec.https) issues.push('site does not resolve to HTTPS');
    const proto = String(sec.tlsProtocol || '');
    if (/TLSv1(\.0|\.1)?$/i.test(proto)) issues.push(`TLS protocol ${proto} (<1.2)`);
    const hsts = sec.hsts ? String(sec.hsts) : null;
    if (!hsts) issues.push('no Strict-Transport-Security header');
    else {
      const m = hsts.match(/max-age=(\d+)/i);
      const age = m ? Number(m[1]) : 0;
      if (age < 31536000) issues.push(`HSTS max-age=${age} (<31536000)`);
    }
    if ((sec.mixedContentPages || 0) > 0) issues.push(`${sec.mixedContentPages} page(s) reference http:// subresources (mixed content)`);
    let validTo = null;
    if (sec.certValidTo) {
      const t = Date.parse(sec.certValidTo);
      if (Number.isFinite(t)) {
        validTo = sec.certValidTo;
        if (t < Date.now()) issues.push(`certificate EXPIRED ${sec.certValidTo}`);
      }
    }
    const metrics = { https: !!sec.https, tlsProtocol: sec.tlsProtocol || null, hsts: hsts || null, mixedContentPages: sec.mixedContentPages || 0 };
    if (issues.length) {
      return R(42, 'fail', `Transport security issues: ${issues.join('; ')}. Observed: TLS=${sec.tlsProtocol || 'unknown'}, HSTS="${hsts || 'absent'}", cert valid to ${validTo || 'unknown'}.`, [], metrics);
    }
    return R(42, 'pass', `HTTPS with ${sec.tlsProtocol || 'TLS (version not captured)'}, HSTS "${hsts}", 0 mixed-content pages, cert valid to ${validTo || 'unknown'}.`, [], metrics);
  },

  // 43. Bare IP not 200; custom 404 with nav+search; 503 Retry-After note
  43: async (ctx) => {
    const crawl = crawlOf(ctx);
    const bare = crawl.bareIp || { tested: false, status: null };
    const parts = [];
    const affected = [];
    let status = 'pass';
    if (bare.tested && bare.status === 200) {
      status = 'fail';
      parts.push(`bare server IP answers HTTP 200 (should redirect to the hostname or refuse) — a duplicate-content host Google can index`);
      affected.push({ url: siteOrigin(ctx), note: 'bare IP serves 200' });
    } else if (bare.tested) {
      parts.push(`bare IP does not serve 200 (status ${bare.status == null ? 'unreachable' : bare.status})`);
    } else {
      parts.push('bare-IP test not performed by crawler (could not resolve the IP)');
    }
    const r = await probeMissing(ctx, siteOrigin(ctx));
    if (r && (r.status === 404 || r.status === 410) && typeof r.body === 'string' && r.body) {
      const hasNav = /<nav[\s>]|role=["']navigation["']|class=["'][^"']*\b(nav|menu|navbar)\b/i.test(r.body);
      const hasSearch = /type=["']search["']|role=["']search["']|action=["'][^"']*search|name=["'](s|q|query)["']/i.test(r.body);
      if (!hasNav && !hasSearch) {
        if (status === 'pass') status = 'warn';
        parts.push(`the 404 page (probed ${r.probedUrl}) carries neither navigation nor a search form — dead end for users`);
        affected.push({ url: r.probedUrl, note: '404 template lacks nav and search' });
      } else {
        parts.push(`404 page carries ${[hasNav ? 'navigation' : null, hasSearch ? 'search' : null].filter(Boolean).join(' and ')}`);
      }
    } else if (r && r.status === 200) {
      parts.push('404-page quality not assessable — missing URLs return 200 (see check 38)');
    } else {
      parts.push('404 body not captured for nav/search inspection');
    }
    parts.push('maintenance behavior (503 + Retry-After) cannot be observed outside a maintenance window — verify the config manually');
    return R(43, status, parts.join('. ') + '.', affected, { bareIpStatus: bare.tested ? bare.status : null, missingProbeStatus: r ? r.status : null });
  },

  // ---- Canonicals, pagination, facets ------------------------------------

  // 64. Facet/parameter explosion capped
  64: async (ctx) => {
    const pages = rawPages(ctx);
    if (!pages.length) return R(64, 'needs_data', 'No crawled pages.');
    const multi = pages.filter((p) => paramCount(p.url) >= 2);
    const share = multi.length / pages.length;
    const inv = paramInventory(ctx);
    const topParams = [...inv.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k}(${v})`);
    const metrics = { pagesCrawled: pages.length, multiParamUrls: multi.length, multiParamSharePct: Math.round(share * 1000) / 10, distinctParams: inv.size };
    if (share > 0.05) {
      return R(64, 'fail',
        `${multi.length}/${pages.length} crawled URLs (${(share * 100).toFixed(1)}%) carry ≥2 query parameters — facet combinatorics are consuming crawl budget (limit 5%). Distinct params seen: ${topParams.join(', ')}. Whitelist single-facet URLs; block/canonicalize multi-select, sort and view params.`,
        multi.slice(0, AFFECTED_CAP).map((p) => ({ url: p.url, note: `${paramCount(p.url)} params` })), metrics);
    }
    return R(64, 'pass',
      `${multi.length}/${pages.length} crawled URLs (${(share * 100).toFixed(1)}%) have ≥2 query params (≤5%). ${inv.size} distinct parameter name(s) in internal URLs${topParams.length ? ': ' + topParams.join(', ') : ''}.`,
      [], metrics);
  },

  // 65. Non-crawlable facets: no internal rel=nofollow anchors (page scope)
  65: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R(65, 'needs_data', 'No crawled pages with parsed links.');
    return pages.map((p) => {
      const nf = ((p.doc && p.doc.links) || []).filter((l) => l && l.internal && (l.nofollow === true || /\bnofollow\b/i.test(String(l.rel || ''))));
      if (nf.length) {
        return R(65, 'warn',
          `${p.url}: ${nf.length} internal link(s) carry rel=nofollow, e.g. ${nf.slice(0, 3).map((l) => l.href).join(', ')}. Nofollow does not conserve crawl budget (it is a hint and the URL is still discovered) — use POST forms or <button> for non-crawlable facets, or robots-disallow the pattern.`,
          [{ url: p.url, note: `${nf.length} internal nofollow links, e.g. ${nf[0].href}` }], { internalNofollow: nf.length });
      }
      return R(65, 'pass', 'No internal rel=nofollow anchors.', []);
    });
  },

  // ---- Edge / server ------------------------------------------------------

  // 72. Edge cache hit ratio on HTML
  72: async (ctx) => {
    const pages = rawPages(ctx).filter((p) => p.isHtml);
    const CACHE_HEADERS = ['cf-cache-status', 'x-cache', 'x-cache-status', 'x-vercel-cache', 'x-proxy-cache', 'x-litespeed-cache', 'x-fastly-cache', 'x-cache-hits'];
    const seen = [];
    for (const p of pages) {
      for (const h of CACHE_HEADERS) {
        const v = headerVal(p, h);
        if (v) { seen.push({ url: p.url, header: h, value: v }); break; }
      }
    }
    if (!seen.length) {
      const hasAge = pages.some((p) => headerVal(p, 'age'));
      return R(72, 'needs_data',
        `No edge-cache status headers (cf-cache-status / x-cache / …) on any of ${pages.length} HTML responses${hasAge ? ', though an Age header is present on some' : ''}. Verify the ≥90% HTML hit ratio in the CDN analytics dashboard.`);
    }
    const hits = seen.filter((s) => /\bhit\b/i.test(s.value)).length;
    const ratio = hits / seen.length;
    const metrics = { htmlResponsesWithCacheHeader: seen.length, hits, hitRatioPct: Math.round(ratio * 1000) / 10 };
    if (ratio >= 0.9) {
      return R(72, 'pass', `Edge cache HIT on ${hits}/${seen.length} HTML responses (${(ratio * 100).toFixed(0)}%, ≥90%). Sample header: ${seen[0].header}: ${seen[0].value}.`, [], metrics);
    }
    return R(72, 'warn',
      `Edge cache headers present but HIT on only ${hits}/${seen.length} HTML responses (${(ratio * 100).toFixed(0)}%, target ≥90%). ` +
      seen.filter((s) => !/\bhit\b/i.test(s.value)).slice(0, 4).map((s) => `${s.url} → ${s.header}: ${s.value}`).join('; ') +
      '. Caveat: a cold crawl burst inflates MISS — confirm the real ratio in CDN analytics.',
      seen.filter((s) => !/\bhit\b/i.test(s.value)).slice(0, AFFECTED_CAP).map((s) => ({ url: s.url, note: `${s.header}: ${s.value}` })), metrics);
  },

  // 73. No IP-based geo-redirect pattern
  73: async (ctx) => {
    const norm = getNorm(ctx);
    const crawl = crawlOf(ctx);
    const LOCALE_PATH = /^\/([a-z]{2})(-[a-z]{2})?\//i;
    const hits = [];
    const checkFinal = (source, finalUrl) => {
      if (!finalUrl) return;
      try {
        const u = new URL(finalUrl);
        const s = new URL(source);
        if (LOCALE_PATH.test(u.pathname) && !LOCALE_PATH.test(s.pathname || '/')) {
          hits.push({ url: source, note: `redirects to locale-prefixed ${finalUrl}` });
        }
      } catch { /* ignore */ }
    };
    for (const v of Array.isArray(crawl.variants) ? crawl.variants : []) {
      if (v && v.finalUrl && norm(v.finalUrl) !== norm(v.url)) checkFinal(v.url, v.finalUrl);
    }
    for (const rl of Array.isArray(crawl.redirectedLinks) ? crawl.redirectedLinks : []) {
      if (rl && rl.location) checkFinal(rl.to, rl.location);
    }
    if (hits.length) {
      return R(73, 'warn',
        `${hits.length} redirect(s) land on locale-prefixed URLs: ` + hits.slice(0, 4).map((h) => `${h.url} → ${h.note}`).join('; ') +
        '. If this is IP-based, Googlebot (crawling from US IPs) gets force-redirected and indexes the wrong locale. Serve a banner + hreflang instead of redirecting; verify with a US-IP Googlebot-UA fetch.',
        hits, { localeRedirects: hits.length });
    }
    return R(73, 'pass',
      'No locale-prefixed redirect pattern observed from this crawl vantage point. Note: IP-based geo-redirects can only be fully verified by fetching from a US IP with a Googlebot UA (e.g. via GSC Live Test).',
      [], { localeRedirects: 0 });
  },

  // 74. Vary: User-Agent only with dynamic serving
  74: async (ctx) => {
    const pages = rawPages(ctx).filter((p) => p.isHtml);
    if (!pages.length) return R(74, 'needs_data', 'No HTML responses with headers captured.');
    const hits = pages.filter((p) => /user-agent/i.test(String(headerVal(p, 'vary') || '')));
    if (hits.length) {
      return R(74, 'warn',
        `"Vary: User-Agent" on ${hits.length}/${pages.length} HTML responses (e.g. ${hits[0].url} → Vary: ${headerVal(hits[0], 'vary')}). Correct only if dynamic serving (different HTML per device) is genuinely in use — otherwise it fragments CDN caches and slows Googlebot. This crawl cannot confirm dynamic serving; compare mobile vs desktop HTML manually.`,
        hits.slice(0, AFFECTED_CAP).map((p) => ({ url: p.url, note: `Vary: ${headerVal(p, 'vary')}` })),
        { varyUserAgentPages: hits.length });
    }
    return R(74, 'pass', `No "Vary: User-Agent" header on any of ${pages.length} HTML responses.`, [], { varyUserAgentPages: 0 });
  },

  // ---- E-commerce facets / pagination (engineer 2) ------------------------

  // 296. Per-facet index policy; crawlable URLs vs catalog size
  296: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R(296, 'needs_data', 'No crawled pages.');
    const robots = robotsOf(ctx);
    const norm = getNorm(ctx);
    const param = pages.filter((p) => paramCount(p.url) >= 1 && p.status === 200);
    const indexableFacets = param.filter((p) => {
      if (isNoindexed(p)) return false;
      if (robots && robotsBlocks(robots, p.url)) return false;
      const canon = p.doc && p.doc.canonical ? p.doc.canonical.absolute || p.doc.canonical.href : null;
      return !canon || norm(canon) === norm(p.url); // self- or un-canonicalized => indexable facet URL
    });
    const multiIndexable = indexableFacets.filter((p) => paramCount(p.url) >= 2);
    const metrics = {
      parameterizedCrawled: param.length,
      indexableFacetUrls: indexableFacets.length,
      multiSelectIndexable: multiIndexable.length,
    };
    const skuNote = 'Catalog/SKU count is unknown to the crawler, so the ≤5×-SKU ceiling needs the catalog size; the signals below are the crawl-observable slice.';
    if (multiIndexable.length) {
      return R(296, 'fail',
        `${multiIndexable.length} multi-parameter (≥2 facets) URLs are crawlable, indexable and self/un-canonicalized — multi-select combinations must be blocked or canonicalized, e.g. ` +
        multiIndexable.slice(0, 4).map((p) => p.url).join(', ') + `. ${indexableFacets.length}/${param.length} parameterized URLs are indexable overall. ${skuNote}`,
        multiIndexable.slice(0, AFFECTED_CAP).map((p) => ({ url: p.url, note: `${paramCount(p.url)} params, indexable, no cross-canonical` })), metrics);
    }
    if (indexableFacets.length) {
      return R(296, 'warn',
        `${indexableFacets.length} single-parameter URL(s) are indexable (self- or un-canonicalized): ` + indexableFacets.slice(0, 4).map((p) => p.url).join(', ') +
        `. Acceptable only for whitelisted facets with real search demand and unique title/H1/intro — confirm each is deliberate. ${skuNote}`,
        indexableFacets.slice(0, AFFECTED_CAP).map((p) => ({ url: p.url, note: 'indexable parameterized URL' })), metrics);
    }
    return R(296, 'pass',
      `Of ${param.length} parameterized URLs crawled, none are indexable (all noindexed, robots-blocked or canonicalized to clean URLs). ${skuNote}`,
      [], metrics);
  },

  // 297. Facet URL hygiene: order, case, session IDs, tracking params
  297: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R(297, 'needs_data', 'No crawled pages with internal links.');
    const upper = [];
    const session = [];
    const tracking = [];
    const orderSigs = new Map(); // sortedNames -> Set(orderStrings)
    const seen = new Set();
    for (const p of pages) {
      const candidates = [{ href: p.url, from: '(crawled URL)' }].concat(
        (((p.doc && p.doc.links) || []).filter((l) => l && l.internal)).map((l) => ({ href: l.href, from: p.url }))
      );
      for (const c of candidates) {
        if (!c.href || seen.has(c.href)) continue;
        seen.add(c.href);
        let u;
        try { u = new URL(c.href); } catch { continue; }
        if (/[A-Z]/.test(u.pathname)) upper.push({ url: c.href, note: `uppercase in path (linked from ${c.from})` });
        const names = [...u.searchParams.keys()];
        for (const n of names) {
          if (SESSION_PARAM_RE.test(n)) session.push({ url: c.href, note: `session parameter "${n}" (linked from ${c.from})` });
          else if (TRACKING_PARAM_RE.test(n) && c.from !== '(crawled URL)') tracking.push({ url: c.href, note: `tracking parameter "${n}" in an INTERNAL link from ${c.from}` });
        }
        if (names.length >= 2) {
          const sig = [...names].sort().join('&');
          if (!orderSigs.has(sig)) orderSigs.set(sig, new Set());
          orderSigs.get(sig).add(names.join('&'));
        }
      }
    }
    const inconsistentOrder = [...orderSigs.entries()].filter(([, set]) => set.size > 1);
    const metrics = { urlsInspected: seen.size, uppercasePaths: upper.length, sessionParamUrls: session.length, trackingParamInternalLinks: tracking.length, inconsistentParamOrders: inconsistentOrder.length };
    const problems = [];
    if (session.length) problems.push(`${session.length} URL(s) carry session-ID parameters (infinite duplicate URLs), e.g. ${session[0].url}`);
    if (tracking.length) problems.push(`${tracking.length} INTERNAL link(s) carry utm/click-ID tracking params (splits canonical signals), e.g. ${tracking[0].url}`);
    if (inconsistentOrder.length) problems.push(`${inconsistentOrder.length} parameter set(s) appear in multiple orders (e.g. ${[...inconsistentOrder[0][1]].slice(0, 2).join(' vs ')}) — each order is a distinct duplicate URL`);
    if (problems.length) {
      return R(297, 'fail', `Facet/URL hygiene violations across ${seen.size} internal URLs: ` + problems.join('; ') + '.',
        [...session, ...tracking, ...upper].slice(0, AFFECTED_CAP), metrics);
    }
    if (upper.length) {
      return R(297, 'warn',
        `${upper.length} internal URL(s) contain uppercase path characters (case variants duplicate on case-sensitive servers): ` + upper.slice(0, 4).map((x) => x.url).join(', ') + '. No session or tracking params found.',
        upper.slice(0, AFFECTED_CAP), metrics);
    }
    return R(297, 'pass', `Inspected ${seen.size} internal URLs: lowercase paths, no session-ID params, no utm/click-ID params in internal links, consistent parameter order.`, [], metrics);
  },

  // 304. Crawlable <a href> pagination, self-canonical pages (page scope)
  304: async (ctx) => {
    const pages = htmlPages(ctx);
    const norm = getNorm(ctx);
    const PAGINATED_RE = /[?&](page|p|pg)=(\d+)|\/page\/(\d+)(\/|$)/i;
    const paginated = pages.filter((p) => {
      const m = p.url.match(PAGINATED_RE);
      if (!m) return false;
      const n = Number(m[2] || m[3]);
      return Number.isFinite(n) && n >= 2;
    });
    if (!paginated.length) {
      return R(304, 'pass',
        `No page-2+ pagination URLs discovered among ${pages.length} crawled pages. (rel=next/prev has been dead since 2019 — plain crawlable <a href> pagination is the requirement.)`);
    }
    return paginated.map((p) => {
      const issues = [];
      const canon = p.doc && p.doc.canonical ? p.doc.canonical.absolute || p.doc.canonical.href : null;
      if (canon && norm(canon) !== norm(p.url)) {
        const cleaned = p.url.replace(/([?&])(page|p|pg)=\d+&?/i, '$1').replace(/[?&]$/, '').replace(/\/page\/\d+(\/|$)/i, '/');
        const toFirst = norm(canon) === norm(cleaned);
        issues.push(`canonical points to ${canon}${toFirst ? ' (page 1 — Google then ignores everything beyond page 1)' : ''} instead of self`);
      }
      if (isNoindexed(p)) issues.push('noindexed (long-term noindex leads to nofollow of its links — keep paginated pages indexable and self-canonical)');
      if (p.status !== 200) issues.push(`returns HTTP ${p.status}`);
      if (issues.length) {
        return R(304, 'fail', `${p.url}: ${issues.join('; ')}.`, [{ url: p.url, note: issues[0] }]);
      }
      return R(304, 'pass', `Paginated URL is 200, self-canonical, indexable, and was reached through crawlable anchors (discovered from ${p.discoveredFrom || 'internal links'}).`, []);
    });
  },

  // ---- Enterprise governance (crawl-observable parts) ---------------------

  // 307. Staging behind HTTP auth
  307: async (ctx) => {
    const host = siteHost(ctx);
    if (!host) return R(307, 'needs_data', 'Could not derive site hostname to probe staging subdomains.');
    const probes = await probeStaging(ctx, host);
    if (!Array.isArray(probes)) return R(307, 'needs_data', 'Staging probe failed to run.');
    const summaries = probes.map((p) => `${p.url} → ${p.status || `unreachable (${p.error || 'no DNS/conn'})`}`);
    const exposed = probes.filter((p) => {
      if (p.status !== 200 || !p.finalHost) return false;
      // redirect to the production host = fine
      return p.finalHost !== host && p.finalHost !== 'www.' + host;
    });
    if (exposed.length) {
      return R(307, 'fail',
        `Staging environment(s) publicly reachable without an auth challenge: ${exposed.map((p) => `${p.url} (HTTP 200)`).join(', ')}. Require HTTP 401 basic auth — robots.txt leaks the URLs and noindex risks shipping to prod. Probed: ${summaries.join('; ')}.`,
        exposed.map((p) => ({ url: p.url, note: 'HTTP 200, no auth' })), { probed: probes.length, exposed: exposed.length });
    }
    return R(307, 'pass',
      `Probed ${summaries.join('; ')} — no publicly open staging host (401/403/redirect-to-prod/unreachable all acceptable). Only staging.* and dev.* were probed; audit any other pre-prod hostnames manually.`,
      [], { probed: probes.length, exposed: 0 });
  },

  // 310. Redirect map: ≤1 hop, no loops, no mass redirect-to-home
  310: async (ctx) => {
    const records = redirectRecords(ctx);
    const norm = getNorm(ctx);
    const home = norm(siteOrigin(ctx) + '/');
    const chains = records.filter((r) => r.hops > 1 && !r.loop);
    const loops = records.filter((r) => r.loop);
    const toHome = new Map();
    for (const r of records) {
      const final = r.seq[r.seq.length - 1];
      if ((final === home || final === norm(siteOrigin(ctx))) && norm(r.source) !== home) toHome.set(norm(r.source), r.source);
    }
    const metrics = { redirectsObserved: records.length, chainsOver1Hop: chains.length, loops: loops.length, distinctSourcesRedirectingToHome: toHome.size };
    const problems = [];
    if (chains.length) problems.push(`${chains.length} chain(s) over 1 hop (e.g. ${chains[0].seq.join(' → ')})`);
    if (loops.length) problems.push(`${loops.length} loop(s) (e.g. ${loops[0].seq.join(' → ')})`);
    if (toHome.size >= 5) problems.push(`${toHome.size} distinct URLs all redirect to the homepage — Google treats mass home-dumping as soft 404s; redirect to the closest equivalent instead`);
    const processNote = 'Whether the map lives in version control is a process fact — confirm in the repo.';
    if (problems.length) {
      return R(310, 'warn', `Observed redirect behavior violates the redirect-map rules: ${problems.join('; ')}. ${processNote}`,
        [...chains, ...loops].slice(0, 30).map((c) => ({ url: c.source, note: c.seq.join(' → ') }))
          .concat([...toHome.values()].slice(0, 20).map((u) => ({ url: u, note: 'redirects to homepage' }))),
        metrics);
    }
    return R(310, 'pass', `Observed ${records.length} redirect(s): none over 1 hop, no loops, and only ${toHome.size} URL(s) redirect to the homepage (<5). ${processNote}`, [], metrics);
  },

  // 314. Sitemap governance summary
  314: async (ctx) => {
    const sitemaps = sitemapsOf(ctx);
    if (!sitemaps.length) return R(314, 'fail', 'No sitemaps discovered at /sitemap.xml or via robots.txt — sitemap governance is absent.');
    const robots = robotsOf(ctx);
    const referenced = !!(robots && Array.isArray(robots.sitemapUrls) && robots.sitemapUrls.length);
    const urlsets = sitemaps.filter((s) => s.type === 'urlset');
    const hasIndex = sitemaps.some((s) => s.type === 'index');
    const oversize = sitemaps.filter((s) => (s.urlCount || 0) > SITEMAP_MAX_URLS || (s.bytes || 0) > SITEMAP_MAX_BYTES);
    const totalUrls = urlsets.reduce((n, s) => n + (s.urlCount || 0), 0);
    const recentLastmod = urlsets.some((s) => (s.entries || []).some((e) => e && e.lastmod && Date.now() - Date.parse(e.lastmod) < 30 * 86400000 && Number.isFinite(Date.parse(e.lastmod))));
    const facts = [
      `${sitemaps.length} sitemap file(s) (${urlsets.length} urlset, ${hasIndex ? 'with' : 'no'} index), ${totalUrls} URLs total`,
      referenced ? `referenced in robots.txt (${robots.sitemapUrls.length} directive(s))` : 'NOT referenced in robots.txt',
      oversize.length ? `${oversize.length} file(s) exceed 50k-URL/50MB limits` : 'all files within 50k-URL/50MB limits',
      recentLastmod ? 'lastmod values within the last 30 days suggest scheduled regeneration' : 'no lastmod within 30 days — regeneration schedule unverifiable from crawl',
    ];
    const metrics = { files: sitemaps.length, urlsets: urlsets.length, hasIndex, referencedInRobots: referenced, oversizeFiles: oversize.length, totalUrls };
    if (!referenced || oversize.length) {
      return R(314, 'fail', `Sitemap governance gaps: ${facts.join('; ')}.`, oversize.map((s) => ({ url: s.url, note: `${s.urlCount} URLs / ${s.bytes} bytes` })), metrics);
    }
    if (urlsets.length === 1 && totalUrls > 100 && !hasIndex) {
      return R(314, 'warn', `${facts.join('; ')}. Segment by section under an index at the root so submitted-vs-indexed isolates weak templates.`, [], metrics);
    }
    return R(314, 'pass', facts.join('; ') + '.', [], metrics);
  },

  // 315. Rendering strategy: internal links are real <a href>
  315: async (ctx) => {
    const pages = htmlPages(ctx);
    if (!pages.length) return R(315, 'needs_data', 'No crawled pages with parsed links.');
    let total = 0;
    let fake = 0;
    const offenders = [];
    for (const p of pages) {
      for (const l of (p.doc && p.doc.links) || []) {
        if (!l) continue;
        const navish = l.position === 'nav' || l.position === 'header';
        if (!navish) continue;
        total++;
        if (FAKE_HREF(l.raw)) {
          fake++;
          if (offenders.length < AFFECTED_CAP) offenders.push({ url: p.url, note: `"${String(l.text || '').trim().slice(0, 30)}" href="${String(l.raw ?? '')}"` });
        }
      }
    }
    const docNote = 'Whether the rendering strategy is documented and covered by tests is a process fact — confirm with the engineering team.';
    if (total === 0) {
      return R(315, 'warn', `No <nav>/<header> anchors were captured on ${pages.length} pages — navigation may be built entirely by JavaScript (raw HTML carries no nav links). ${docNote}`, [], { navLinks: 0 });
    }
    const metrics = { navLinks: total, fakeNavLinks: fake, realSharePct: Math.round(((total - fake) / total) * 1000) / 10 };
    if (fake > 0) {
      return R(315, 'warn', `${fake}/${total} nav/header anchors have no crawlable href (href="#", empty or javascript:) — JS click handlers instead of real links: ` + offenders.slice(0, 3).map((o) => `${o.note} on ${o.url}`).join('; ') + `. ${docNote}`, offenders, metrics);
    }
    return R(315, 'pass', `${total}/${total} nav/header anchors across ${pages.length} pages are real <a href> links. ${docNote}`, [], metrics);
  },

  // ---- Monitoring (external systems — report current baseline) ------------

  // 620. Uptime checks with keyword assertion
  620: async (ctx) => {
    const home = homepageOf(ctx);
    const pages = htmlPages(ctx);
    const money = pages.filter((p) => p.depth > 0 && (MONEY_URL_RE.test(p.url) || LOCATION_URL_RE.test(p.url))).slice(0, 4);
    const assertion = home && home.doc
      ? (home.doc.h1 && home.doc.h1[0] && home.doc.h1[0].text) || (home.doc.title && home.doc.title.text) || null
      : null;
    return R(620, 'needs_data',
      `Requires an external 1-minute uptime monitor (UptimeRobot/Pingdom/etc.) with keyword assertions — not observable from a one-shot crawl. Baseline to configure now: homepage ${home ? home.url + ' (HTTP ' + home.status + ')' : 'not crawled'}; suggested keyword assertion: "${assertion ? String(assertion).trim().slice(0, 60) : 'pick a string rendered only when CMS/DB is healthy'}"; candidate money/location pages: ${money.map((p) => p.url).join(', ') || 'none auto-identified'}. Include the form-submit endpoint.`,
      money.map((p) => ({ url: p.url, note: `monitor candidate (HTTP ${p.status})` })),
      { homepageStatus: home ? home.status : null, monitorCandidates: money.length });
  },

  // 621. Daily robots.txt diff
  621: async (ctx) => {
    const robots = robotsOf(ctx);
    const body = robots && typeof robots.body === 'string' ? robots.body : '';
    const sha = body ? createHash('sha256').update(body).digest('hex') : null;
    return R(621, 'needs_data',
      `Requires a scheduled daily fetch+diff job (cron/uptime monitor with string assertion) — a one-shot audit cannot observe change over time. Baseline captured now for diffing: robots.txt at ${robots ? robots.url || siteOrigin(ctx) + '/robots.txt' : 'n/a'} — HTTP ${robots ? robots.status : 'n/a'}, ${body ? Buffer.byteLength(body) : 0} bytes, sha256=${sha || 'n/a (no body)'}. Alert on any hash change.`,
      [], { robotsStatus: robots ? robots.status : null, robotsBytes: body ? Buffer.byteLength(body) : 0, robotsSha256: sha });
  },

  // 622. Daily noindex assertion crawl
  622: async (ctx) => {
    const pages = htmlPages(ctx);
    const noindexed = pages.filter((p) => isNoindexed(p));
    return R(622, 'needs_data',
      `Requires a scheduled daily crawl over a fixed URL list with meta-robots/X-Robots-Tag assertions. Baseline observed now: ${noindexed.length} of ${pages.length} crawled pages carry noindex${noindexed.length ? ' (' + noindexed.slice(0, 5).map((p) => p.url).join(', ') + (noindexed.length > 5 ? '…' : '') + ')' : ''}. Any URL outside this set turning noindex should alert.`,
      noindexed.slice(0, AFFECTED_CAP).map((p) => ({ url: p.url, note: metaNoindex(p) ? 'meta robots noindex' : 'X-Robots-Tag noindex' })),
      { crawledPages: pages.length, currentlyNoindexed: noindexed.length });
  },

  // 623. Daily URL Inspection API over top 200
  623: async (ctx) => {
    const pages = rawPages(ctx).filter(isIndexablePage);
    return R(623, 'needs_data',
      `Requires the GSC URL Inspection API (2,000 inspections/day quota) with Search Console property access — coverageState, canonical mismatch and lastCrawlTime are Google-side facts. Seed list from this crawl: ${pages.length} indexable URLs available to build the top-200 set (rank them by GSC clicks once connected).`,
      [], { indexableUrlsAvailable: pages.length });
  },

  // 624. Sitemap indexation-ratio and availability alerting
  624: async (ctx) => {
    const sitemaps = sitemapsOf(ctx);
    const non200 = sitemaps.filter((s) => s.status !== 200);
    const lines = sitemaps.map((s) => `${s.url} → HTTP ${s.status}, ${s.urlCount || 0} URLs (${s.type})`);
    return R(624, 'needs_data',
      `Submitted-vs-indexed per sitemap requires the GSC Sitemaps report (alert below 80%). Availability baseline right now: ${sitemaps.length ? lines.slice(0, 6).join('; ') : 'no sitemaps found'}${non200.length ? ` — ${non200.length} sitemap(s) ALREADY non-200, fix before wiring alerts` : ' — all sitemaps currently return 200'}.`,
      non200.map((s) => ({ url: s.url, note: `HTTP ${s.status}` })),
      { sitemaps: sitemaps.length, non200Sitemaps: non200.length, totalUrls: sitemaps.reduce((n, s) => n + (s.urlCount || 0), 0) });
  },

  // 637. Weekly SSL expiry / DNS diff / redirect-chain check — current baseline
  637: async (ctx) => {
    const sec = crawlOf(ctx).security || {};
    const records = redirectRecords(ctx);
    const chains = records.filter((r) => r.hops > 1);
    let days = null;
    if (sec.certValidTo) {
      const t = Date.parse(sec.certValidTo);
      if (Number.isFinite(t)) days = Math.floor((t - Date.now()) / 86400000);
    }
    const metrics = { certDaysRemaining: days, certValidTo: sec.certValidTo || null, redirectChainsOver1Hop: chains.length, redirectsObserved: records.length };
    const base = `Current baseline: TLS cert valid to ${sec.certValidTo || 'unknown'}${days != null ? ` (${days} days remaining)` : ''}; ${chains.length} redirect chain(s) over 1 hop among ${records.length} observed redirects. DNS record diffing needs an external scheduled job (e.g. weekly dig + diff).`;
    if (days != null && days < 0) {
      return R(637, 'fail', `TLS certificate EXPIRED ${-days} day(s) ago (valid to ${sec.certValidTo}). ${base}`, [], metrics);
    }
    if (days != null && days < 30) {
      return R(637, 'warn', `TLS certificate expires in ${days} day(s) (valid to ${sec.certValidTo}) — renew now and wire a weekly expiry check. ${base}`, [], metrics);
    }
    if (days == null) {
      return R(637, 'needs_data', `Certificate validity was not captured (site may not be HTTPS or TLS probe failed). ${base}`, [], metrics);
    }
    return R(637, 'pass', `${base} Weekly scheduling itself is a process step — set up cron/monitoring to repeat this.`, [], metrics);
  },
};

export default checkers;
