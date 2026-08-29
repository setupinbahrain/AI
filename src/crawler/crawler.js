// src/crawler/crawler.js
// Site crawler: BFS over same-origin pages with politeness, hostname-variant
// probing, robots/sitemap/llms.txt collection, per-bot access simulation,
// link checking, TLS/security summary and an optional rendered sample.
// crawlSite never throws — partial results are always returned.

import dns from 'node:dns/promises';
import robotsParser from 'robots-parser';
import { XMLParser } from 'fast-xml-parser';
import { fetchUrl, hashContent, DEFAULT_USER_AGENT } from './fetcher.js';
import { parsePage, visibleWordCount } from './parse.js';
import { isRenderAvailable, renderPage } from './render.js';

const OWN_ROBOTS_TOKEN = 'LocalPackAuditor';

// robots-parser matches the token before "/" (exact, lowercased), so
// `robotsToken` is what we pass to isAllowed(); `ua` is the header we send.
const BOT_DEFS = [
  { bot: 'Googlebot', robotsToken: 'Googlebot', ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' },
  { bot: 'Bingbot', robotsToken: 'Bingbot', ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36' },
  { bot: 'GPTBot', robotsToken: 'GPTBot', ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot' },
  { bot: 'OAI-SearchBot', robotsToken: 'OAI-SearchBot', ua: 'Mozilla/5.0 AppleWebKit/537.36; compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot' },
  { bot: 'ChatGPT-User', robotsToken: 'ChatGPT-User', ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot' },
  { bot: 'ClaudeBot', robotsToken: 'ClaudeBot', ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)' },
  { bot: 'Claude-SearchBot', robotsToken: 'Claude-SearchBot', ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)' },
  { bot: 'Claude-User', robotsToken: 'Claude-User', ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +https://www.anthropic.com)' },
  { bot: 'PerplexityBot', robotsToken: 'PerplexityBot', ua: 'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)' },
  { bot: 'Perplexity-User', robotsToken: 'Perplexity-User', ua: 'Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)' },
  { bot: 'CCBot', robotsToken: 'CCBot', ua: 'CCBot/2.0 (https://commoncrawl.org/faq/)' },
  { bot: 'Google-Extended', robotsToken: 'Google-Extended', ua: 'Google-Extended' },
  { bot: 'Amazonbot', robotsToken: 'Amazonbot', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_10_1) AppleWebKit/600.2.5 (KHTML, like Gecko) Version/8.0.2 Safari/600.2.5 (Amazonbot/0.1; +https://developer.amazon.com/support/amazonbot)' },
  { bot: 'Meta-ExternalAgent', robotsToken: 'Meta-ExternalAgent', ua: 'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)' },
  { bot: 'Applebot-Extended', robotsToken: 'Applebot-Extended', ua: 'Mozilla/5.0 (compatible; Applebot-Extended/1.0; +http://www.apple.com/go/applebot)' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toArray(x) {
  if (x == null) return [];
  return Array.isArray(x) ? x : [x];
}

function normalizeUrl(input, base) {
  try {
    const u = base ? new URL(String(input), base) : new URL(String(input));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) {
      u.port = '';
    }
    return u.href;
  } catch {
    return null;
  }
}

/** >=200ms spacing between request starts per host. */
function createHostGate(minGapMs = 200) {
  const nextSlot = new Map();
  return async function gate(url) {
    let host = '';
    try {
      host = new URL(url).host;
    } catch {
      host = '';
    }
    const now = Date.now();
    const slot = Math.max(now, nextSlot.get(host) || 0);
    nextSlot.set(host, slot + minGapMs);
    if (slot > now) await sleep(slot - now);
  };
}

/** Small promise pool preserving input order in the result array. */
async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const lanes = [];
  const laneCount = Math.max(1, Math.min(limit || 1, items.length));
  for (let l = 0; l < laneCount; l++) {
    lanes.push(
      (async () => {
        for (;;) {
          const idx = cursor++;
          if (idx >= items.length) return;
          try {
            results[idx] = await worker(items[idx], idx);
          } catch {
            results[idx] = undefined;
          }
        }
      })()
    );
  }
  await Promise.all(lanes);
  return results;
}

/** Simple line-level robots.txt parser (groups + sitemaps + parse errors). */
export function parseRobotsText(body) {
  const groups = [];
  const sitemapUrls = [];
  const parseErrors = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of String(body || '').split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
    if (!m) {
      parseErrors.push(rawLine.trim());
      continue;
    }
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === 'user-agent' || field === 'useragent') {
      if (lastWasAgent && current) {
        current.agents.push(value);
      } else {
        current = { agents: [value], allow: [], disallow: [], crawlDelay: null };
        groups.push(current);
      }
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (field === 'sitemap') {
      sitemapUrls.push(value);
      continue;
    }
    if (field === 'allow' || field === 'disallow' || field === 'crawl-delay' || field === 'crawldelay') {
      if (!current) {
        current = { agents: ['*'], allow: [], disallow: [], crawlDelay: null };
        groups.push(current);
        parseErrors.push(`Rule before any User-agent line: "${line}"`);
      }
      if (field === 'allow') current.allow.push(value);
      else if (field === 'disallow') current.disallow.push(value);
      else {
        const n = Number(value);
        current.crawlDelay = Number.isFinite(n) ? n : value;
      }
    }
    // Other "field: value" lines (Host, Clean-param, …) are tolerated.
  }
  return { groups, sitemapUrls, parseErrors };
}

function pathShape(url) {
  try {
    const segs = new URL(url).pathname.split('/').filter(Boolean);
    if (!segs.length) return '/';
    return '/' + segs[0] + (segs.length > 1 ? '/*'.repeat(segs.length - 1) : '');
  } catch {
    return '?';
  }
}

export async function crawlSite(startUrl, opts = {}, onProgress) {
  const {
    maxPages = 150,
    maxDepth = 5,
    includeSubdomains = false,
    renderSample = true,
    respectRobots = true,
    concurrency = 5,
  } = opts || {};

  const progress = (event) => {
    if (typeof onProgress === 'function') {
      try {
        onProgress(event);
      } catch {
        /* progress consumers must not break the crawl */
      }
    }
  };

  const startedAt = new Date().toISOString();
  const hostGate = createHostGate(200);
  const politeFetch = async (u, o = {}) => {
    await hostGate(u);
    return fetchUrl(u, { userAgent: DEFAULT_USER_AGENT, cache: true, ...o });
  };

  // Result skeleton — every field of CrawlResult present from the start.
  let start = String(startUrl || '').trim();
  if (start && !/^[a-z][a-z0-9+.-]*:\/\//i.test(start)) start = 'https://' + start;
  const startNorm = normalizeUrl(start) || start;
  let origin = null;
  try {
    origin = new URL(startNorm).origin;
  } catch {
    origin = null;
  }

  const result = {
    startUrl: startNorm,
    origin,
    finalOrigin: origin,
    startedAt,
    finishedAt: null,
    robots: { url: null, status: 0, body: null, bytes: 0, parsed: null, groups: [], sitemapUrls: [], parseErrors: [] },
    llmsTxt: { status: 0, body: null },
    variants: [],
    bareIp: { tested: false, status: null },
    sitemaps: [],
    pages: [],
    brokenLinks: [],
    redirectedLinks: [],
    externalSample: [],
    botAccess: [],
    security: { https: false, tlsProtocol: null, certValidTo: null, hsts: null, mixedContentPages: 0 },
    stats: { pagesCrawled: 0, pagesFailed: 0, totalBytes: 0, fromCacheCount: 0 },
  };

  if (!origin) {
    progress({ type: 'warn', message: `Invalid start URL: ${String(startUrl)}` });
    result.finishedAt = new Date().toISOString();
    return result;
  }

  let fromCacheCount = 0;
  let totalBytes = 0;

  try {
    // ---- Phase: hostname variants --------------------------------------
    progress({ type: 'phase', message: 'Testing hostname variants' });
    const startU = new URL(startNorm);
    const bareHost = startU.hostname.replace(/^www\./i, '');
    const variantDefs = [];
    for (const proto of ['http', 'https']) {
      for (const www of [false, true]) {
        for (const slash of [false, true]) {
          variantDefs.push({
            variant: `${proto}://${www ? 'www.' : ''}`,
            trailingSlash: slash,
            url: `${proto}://${www ? 'www.' : ''}${bareHost}${slash ? '/' : ''}`,
          });
        }
      }
    }
    result.variants = (
      await runPool(variantDefs, Math.min(4, concurrency), async (v) => {
        const r = await politeFetch(v.url, { timeoutMs: 15000, maxBytes: 500_000 });
        return {
          variant: v.variant,
          trailingSlash: v.trailingSlash,
          url: v.url,
          status: r.status,
          redirectChain: r.redirectChain,
          finalUrl: r.status > 0 ? r.finalUrl : null,
        };
      })
    ).filter(Boolean);

    // ---- Resolve final origin ------------------------------------------
    const initial = await politeFetch(startNorm, { wantTls: startNorm.startsWith('https:') });
    if (initial.fromCache) fromCacheCount++;
    const finalStartUrl = normalizeUrl(initial.finalUrl) || startNorm;
    let finalOrigin = origin;
    try {
      finalOrigin = new URL(finalStartUrl).origin;
    } catch {
      finalOrigin = origin;
    }
    result.finalOrigin = finalOrigin;
    const homepage = finalOrigin + '/';

    let originResp = initial;
    if (finalOrigin !== origin || new URL(finalStartUrl).pathname !== '/') {
      originResp = await politeFetch(homepage, { wantTls: finalOrigin.startsWith('https:') });
      if (originResp.fromCache) fromCacheCount++;
    }
    const tlsInfo = originResp.tlsInfo || initial.tlsInfo || null;

    // ---- Phase: robots / llms / sitemaps -------------------------------
    progress({ type: 'phase', message: 'Fetching robots.txt, llms.txt and sitemaps' });
    const robotsUrl = finalOrigin + '/robots.txt';
    const robotsResp = await politeFetch(robotsUrl, { maxBytes: 2_000_000 });
    if (robotsResp.fromCache) fromCacheCount++;
    const robotsBody = robotsResp.status === 200 && robotsResp.body ? robotsResp.body : null;
    let robotsInstance = null;
    if (robotsBody) {
      try {
        robotsInstance = robotsParser(robotsUrl, robotsBody);
      } catch {
        robotsInstance = null;
      }
    }
    const simple = robotsBody
      ? parseRobotsText(robotsBody)
      : { groups: [], sitemapUrls: [], parseErrors: [] };
    result.robots = {
      url: robotsUrl,
      status: robotsResp.status,
      body: robotsBody,
      bytes: robotsResp.bytes || 0,
      parsed: null, // robots-parser instance intentionally not stored
      groups: simple.groups,
      sitemapUrls: simple.sitemapUrls.map((s) => normalizeUrl(s, robotsUrl)).filter(Boolean),
      parseErrors: simple.parseErrors,
    };

    const llmsResp = await politeFetch(finalOrigin + '/llms.txt', { maxBytes: 2_000_000 });
    if (llmsResp.fromCache) fromCacheCount++;
    result.llmsTxt = { status: llmsResp.status, body: llmsResp.status === 200 ? llmsResp.body : null };

    // Sitemaps: robots-referenced + conventional locations; recurse indexes.
    const xmlParser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });
    const sitemapQueue = [];
    const sitemapSeen = new Set();
    for (const s of [...result.robots.sitemapUrls, finalOrigin + '/sitemap.xml', finalOrigin + '/sitemap_index.xml']) {
      if (s && !sitemapSeen.has(s)) {
        sitemapSeen.add(s);
        sitemapQueue.push(s);
      }
    }
    while (sitemapQueue.length && result.sitemaps.length < 20) {
      const smUrl = sitemapQueue.shift();
      const rec = {
        url: smUrl,
        status: 0,
        bytes: 0,
        urlCount: 0,
        type: 'invalid',
        lastmodPresent: false,
        entries: [],
        errors: [],
      };
      try {
        const r = await politeFetch(smUrl, { maxBytes: 20_000_000, timeoutMs: 30000 });
        if (r.fromCache) fromCacheCount++;
        rec.status = r.status;
        rec.bytes = r.bytes || 0;
        if (r.status !== 200 || !r.body) {
          rec.errors.push(r.error || `HTTP ${r.status}`);
        } else {
          let xml = null;
          try {
            xml = xmlParser.parse(r.body);
          } catch (e) {
            rec.errors.push('XML parse error: ' + String((e && e.message) || e));
          }
          if (xml && xml.sitemapindex !== undefined) {
            rec.type = 'index';
            const children = toArray(xml.sitemapindex && xml.sitemapindex.sitemap);
            rec.urlCount = children.length;
            for (const c of children) {
              const loc = c && c.loc != null ? String(c.loc).trim() : null;
              const lastmod = c && c.lastmod != null ? String(c.lastmod).trim() : null;
              if (lastmod) rec.lastmodPresent = true;
              if (!loc) continue;
              if (rec.entries.length < 5000) rec.entries.push({ loc, lastmod });
              const child = normalizeUrl(loc, smUrl);
              if (child && !sitemapSeen.has(child)) {
                sitemapSeen.add(child);
                sitemapQueue.push(child);
              }
            }
          } else if (xml && xml.urlset !== undefined) {
            rec.type = 'urlset';
            const children = toArray(xml.urlset && xml.urlset.url);
            rec.urlCount = children.length;
            for (const c of children) {
              const loc = c && c.loc != null ? String(c.loc).trim() : null;
              const lastmod = c && c.lastmod != null ? String(c.lastmod).trim() : null;
              if (lastmod) rec.lastmodPresent = true;
              if (loc && rec.entries.length < 5000) rec.entries.push({ loc, lastmod });
            }
          } else if (!rec.errors.length) {
            rec.errors.push('Not a sitemap: missing <urlset>/<sitemapindex> root element');
          }
        }
      } catch (e) {
        rec.errors.push(String((e && e.message) || e));
      }
      result.sitemaps.push(rec);
    }

    // ---- Phase: bot access ---------------------------------------------
    progress({ type: 'phase', message: 'Simulating search/AI bot access' });
    result.botAccess = (
      await runPool(BOT_DEFS, Math.min(3, concurrency), async (b) => {
        let allowedByRobots = true;
        try {
          if (robotsInstance) {
            const a = robotsInstance.isAllowed(homepage, b.robotsToken);
            allowedByRobots = a !== false;
          }
        } catch {
          allowedByRobots = true;
        }
        let fetchStatus = null;
        try {
          const r = await politeFetch(homepage, { userAgent: b.ua, maxBytes: 500_000 });
          if (r.fromCache) fromCacheCount++;
          fetchStatus = r.status > 0 ? r.status : null;
        } catch {
          fetchStatus = null;
        }
        return { bot: b.bot, allowedByRobots, fetchStatus };
      })
    ).filter(Boolean);

    // ---- Bare IP --------------------------------------------------------
    try {
      const { address, family } = await dns.lookup(new URL(finalOrigin).hostname);
      const ipUrl = family === 6 ? `http://[${address}]/` : `http://${address}/`;
      result.bareIp.tested = true;
      try {
        const r = await fetchUrl(ipUrl, {
          userAgent: DEFAULT_USER_AGENT,
          cache: false,
          timeoutMs: 5000,
          maxBytes: 200_000,
        });
        result.bareIp.status = r.status > 0 ? r.status : null;
      } catch {
        result.bareIp.status = null;
      }
    } catch {
      result.bareIp = { tested: false, status: null };
    }

    // ---- Phase: BFS crawl ----------------------------------------------
    progress({ type: 'phase', message: `Crawling pages (max ${maxPages})` });
    const scopeBase = new URL(finalOrigin);
    const scopeHost = scopeBase.hostname.replace(/^www\./i, '').toLowerCase();
    const inScope = (urlStr) => {
      try {
        const u = new URL(urlStr);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
        const h = u.hostname.replace(/^www\./i, '').toLowerCase();
        if (includeSubdomains) return h === scopeHost || h.endsWith('.' + scopeHost);
        return h === scopeHost;
      } catch {
        return false;
      }
    };

    const allowedForUs = (urlStr) => {
      if (!respectRobots || !robotsInstance) return true;
      try {
        return robotsInstance.isAllowed(urlStr, OWN_ROBOTS_TOKEN) !== false;
      } catch {
        return true;
      }
    };

    const pages = result.pages;
    const visited = new Set([finalStartUrl]);
    const finalUrlOf = new Map(); // requested url -> final url
    let skippedByRobots = 0;
    let frontier = [{ url: finalStartUrl, depth: 0, discoveredFrom: null }];

    while (frontier.length && pages.length < maxPages) {
      const batch = frontier.splice(0, Math.max(1, maxPages - pages.length));
      const discovered = [];
      await runPool(batch, concurrency, async (item) => {
        const r = await politeFetch(item.url);
        if (r.fromCache) fromCacheCount++;
        totalBytes += r.bytes || 0;
        const ctype = (r.headers && r.headers['content-type']) || '';
        const body = r.body || '';
        const isHtml =
          /html/i.test(ctype) || (!ctype && /^\s*(<!doctype html|<html)/i.test(body));
        let doc = null;
        if (isHtml && r.status >= 200 && r.status < 300 && body) {
          try {
            doc = parsePage(r.finalUrl || item.url, body);
            doc.xRobotsTag = (r.headers && r.headers['x-robots-tag']) || null;
          } catch {
            doc = null;
          }
        }
        pages.push({
          url: item.url,
          status: r.status,
          headers: r.headers || {},
          redirectChain: r.redirectChain || [],
          contentHash: r.contentHash || (body ? hashContent(body) : null),
          fetchedAt: r.fetchedAt,
          depth: item.depth,
          discoveredFrom: item.discoveredFrom,
          doc,
          renderedDoc: null,
          renderDelta: null,
          isHtml: !!isHtml,
          bytes: r.bytes || 0,
        });
        if (r.error && r.status === 0) {
          progress({ type: 'warn', url: item.url, message: `Fetch failed: ${r.error}` });
        }
        const fu = normalizeUrl(r.finalUrl);
        if (fu) {
          finalUrlOf.set(item.url, fu);
          visited.add(fu);
        }
        if (doc && item.depth < maxDepth) {
          for (const l of doc.links) {
            if (!l.href) continue;
            const target = normalizeUrl(l.href);
            if (!target || visited.has(target) || !inScope(target)) continue;
            if (!allowedForUs(target)) {
              visited.add(target);
              skippedByRobots++;
              continue;
            }
            visited.add(target);
            discovered.push({ url: target, depth: item.depth + 1, discoveredFrom: item.url });
          }
        }
        progress({
          type: 'page',
          url: item.url,
          done: pages.length,
          total: Math.min(maxPages, pages.length + frontier.length + discovered.length),
        });
      });
      frontier = frontier.concat(discovered);
    }
    if (skippedByRobots > 0) {
      progress({
        type: 'warn',
        message: `${skippedByRobots} URL(s) skipped: disallowed by robots.txt for our crawler`,
      });
    }

    // ---- Phase: link checking ------------------------------------------
    progress({ type: 'phase', message: 'Checking internal and external links' });
    const statusByUrl = new Map();
    const chainByUrl = new Map();
    for (const p of pages) {
      statusByUrl.set(p.url, p.status);
      chainByUrl.set(p.url, p.redirectChain || []);
      const fu = finalUrlOf.get(p.url);
      if (fu && !statusByUrl.has(fu)) {
        statusByUrl.set(fu, p.status);
        chainByUrl.set(fu, []);
      }
    }
    const internalTargets = new Map(); // to -> first from
    const externalTargets = new Map();
    for (const p of pages) {
      if (!p.doc) continue;
      for (const l of p.doc.links) {
        const t = normalizeUrl(l.href);
        if (!t) continue;
        if (inScope(t)) {
          if (!internalTargets.has(t)) internalTargets.set(t, p.url);
        } else if (!externalTargets.has(t)) {
          externalTargets.set(t, p.url);
        }
      }
    }
    const classify = (from, to, status, chain) => {
      if (chain && chain.length) {
        result.redirectedLinks.push({ from, to, status: chain[0].status, location: chain[0].location });
      }
      if (status >= 400) result.brokenLinks.push({ from, to, status });
    };
    const toCheck = [];
    for (const [to, from] of internalTargets) {
      if (statusByUrl.has(to)) {
        classify(from, to, statusByUrl.get(to), chainByUrl.get(to) || []);
      } else if (toCheck.length < 300) {
        toCheck.push({ to, from });
      }
    }
    await runPool(toCheck, concurrency, async ({ to, from }) => {
      const r = await politeFetch(to, { maxBytes: 200_000, timeoutMs: 15000 });
      if (r.fromCache) fromCacheCount++;
      if (r.status > 0) classify(from, to, r.status, r.redirectChain || []);
    });

    const externalList = [...externalTargets.keys()].slice(0, 30);
    result.externalSample = (
      await runPool(externalList, Math.min(5, concurrency), async (u) => {
        try {
          const r = await politeFetch(u, { maxBytes: 200_000, timeoutMs: 10000 });
          if (r.fromCache) fromCacheCount++;
          return { url: u, status: r.status };
        } catch {
          return { url: u, status: 0 };
        }
      })
    ).filter(Boolean);

    // ---- Security summary ----------------------------------------------
    result.security = {
      https: finalOrigin.startsWith('https:'),
      tlsProtocol: tlsInfo ? tlsInfo.protocol : null,
      certValidTo: tlsInfo ? tlsInfo.validTo : null,
      hsts:
        (originResp.headers && originResp.headers['strict-transport-security']) ||
        (initial.headers && initial.headers['strict-transport-security']) ||
        null,
      mixedContentPages: pages.filter((p) => p.doc && p.doc.mixedContentCandidates.length > 0).length,
    };

    // ---- Phase: render sample ------------------------------------------
    let renderOk = false;
    if (renderSample) {
      try {
        renderOk = await isRenderAvailable();
      } catch {
        renderOk = false;
      }
    }
    if (renderSample && renderOk) {
      progress({ type: 'phase', message: 'Rendering sample pages with Chromium' });
      const htmlPages = pages.filter((p) => p.doc && p.status >= 200 && p.status < 300);
      const homePage =
        htmlPages.find((p) => {
          try {
            return new URL(p.url).pathname === '/';
          } catch {
            return false;
          }
        }) || htmlPages[0];
      const shapes = new Map();
      for (const p of htmlPages) {
        if (p === homePage) continue;
        const shape = pathShape(p.url);
        const cur = shapes.get(shape);
        if (cur) cur.count++;
        else shapes.set(shape, { count: 1, page: p });
      }
      const picks = [];
      const seenPick = new Set();
      for (const p of [
        homePage,
        ...[...shapes.values()].sort((a, b) => b.count - a.count).slice(0, 5).map((s) => s.page),
      ]) {
        if (p && !seenPick.has(p.url)) {
          seenPick.add(p.url);
          picks.push(p);
        }
      }
      for (const p of picks) {
        try {
          const rendered = await renderPage(p.url);
          if (rendered.html) {
            const rdoc = parsePage(p.url, rendered.html);
            rdoc.xRobotsTag = (p.headers && p.headers['x-robots-tag']) || null;
            p.renderedDoc = rdoc;
            p.renderDelta = {
              rawWords: p.doc ? p.doc.wordCount : 0,
              renderedWords: visibleWordCount(rendered.html),
              rawLinks: p.doc ? p.doc.links.length : 0,
              renderedLinks: rdoc.links.length,
            };
          } else {
            progress({
              type: 'warn',
              url: p.url,
              message: `Render failed: ${rendered.error || 'no HTML returned'}`,
            });
          }
        } catch (e) {
          progress({ type: 'warn', url: p.url, message: `Render failed: ${String((e && e.message) || e)}` });
        }
      }
    } else if (renderSample) {
      progress({ type: 'warn', message: 'Chromium not available — render sample skipped' });
    }
  } catch (err) {
    progress({ type: 'warn', message: `Crawl error: ${String((err && err.message) || err)}` });
  }

  // ---- Stats ------------------------------------------------------------
  result.stats = {
    pagesCrawled: result.pages.length,
    pagesFailed: result.pages.filter((p) => p.status === 0 || p.status >= 400).length,
    totalBytes,
    fromCacheCount,
  };
  result.finishedAt = new Date().toISOString();
  progress({ type: 'phase', message: 'Crawl complete', done: result.pages.length, total: result.pages.length });
  return result;
}
