// src/audit/checkers/ai-layer.js
// Automated checkers for the AI answer layer (AEO/GEO): retrieval-bot access,
// rendering/parsability, chunk hygiene, AEO surface mechanics, GEO citability,
// llms.txt honest status, local∩AI on-site checks, anti-pattern audit, and
// AI-visibility measurement protocols (ids 317–424 and 693–703).
// Contract: export const checkers = { [id]: async (ctx) => CheckResult|CheckResult[] }
// ctx = { crawl, registryEntry, options, helpers: {pages, homepage, norm, sameSite}, results }

import * as cheerio from 'cheerio';
import { fetchUrl } from '../../crawler/fetcher.js';
import { parsePage } from '../../crawler/parse.js';

const AFFECTED_CAP = 50;

// ---------------------------------------------------------------------------
// Generic helpers (defensive: every crawl field may be absent)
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

function collapseWs(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

function wordsOf(s) {
  const t = collapseWs(s);
  return t ? t.split(' ') : [];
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

function normOf(ctx) {
  return ctx && ctx.helpers && typeof ctx.helpers.norm === 'function' ? ctx.helpers.norm : localNorm;
}

function pathOf(url) {
  try {
    return new URL(url).pathname || '/';
  } catch {
    return String(url || '');
  }
}

function shortPath(url) {
  const p = pathOf(url);
  return p.length > 60 ? p.slice(0, 57) + '…' : p || '/';
}

function uniq(arr) {
  return [...new Set(arr || [])];
}

function crawlOf(ctx) {
  return (ctx && ctx.crawl) || {};
}

function htmlPages(ctx) {
  if (ctx && ctx.helpers && Array.isArray(ctx.helpers.pages) && ctx.helpers.pages.length) {
    return ctx.helpers.pages;
  }
  const c = crawlOf(ctx);
  return (Array.isArray(c.pages) ? c.pages : []).filter((p) => p && p.isHtml && p.doc);
}

function homepageOf(ctx) {
  if (ctx && ctx.helpers && ctx.helpers.homepage) return ctx.helpers.homepage;
  return htmlPages(ctx)[0] || null;
}

/** Content pages: real prose pages worth chunk-level analysis. */
function contentPages(ctx) {
  return htmlPages(ctx).filter((p) => p.doc && p.doc.wordCount > 300);
}

/** Priority pages: the deepest content assets (citation-earning candidates). */
function priorityPages(ctx) {
  const list = htmlPages(ctx)
    .filter((p) => p.doc && p.doc.wordCount >= 400)
    .sort((a, b) => (b.doc.wordCount || 0) - (a.doc.wordCount || 0))
    .slice(0, 15);
  return list.length ? list : contentPages(ctx).slice(0, 10);
}

function headerVal(page, name) {
  if (!page || !page.headers || typeof page.headers !== 'object') return null;
  const v = page.headers[name];
  return v == null ? null : String(v);
}

// ---------------------------------------------------------------------------
// Bot access helpers
// ---------------------------------------------------------------------------

const RETRIEVAL_BOTS = [
  'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User',
  'PerplexityBot', 'Perplexity-User', 'Bingbot', 'Googlebot',
];
const TRAINING_BOTS = [
  'GPTBot', 'ClaudeBot', 'Meta-ExternalAgent', 'CCBot', 'Amazonbot',
  'Google-Extended', 'Applebot-Extended',
];

function botMap(ctx) {
  const m = new Map();
  const list = crawlOf(ctx).botAccess;
  for (const b of Array.isArray(list) ? list : []) {
    if (b && b.bot) m.set(String(b.bot).toLowerCase(), b);
  }
  return m;
}

function botEntry(map, name) {
  return map.get(String(name).toLowerCase()) || null;
}

// ---------------------------------------------------------------------------
// JSON-LD helpers
// ---------------------------------------------------------------------------

function jsonLdNodes(doc) {
  const out = [];
  if (!doc || !Array.isArray(doc.jsonLd)) return out;
  for (const block of doc.jsonLd) {
    if (!block || !block.parsed) continue;
    const stack = [block.parsed];
    let guard = 0;
    while (stack.length && guard < 4000) {
      guard += 1;
      const n = stack.pop();
      if (Array.isArray(n)) { for (const v of n) stack.push(v); continue; }
      if (!n || typeof n !== 'object') continue;
      if (n['@type']) out.push(n);
      for (const v of Object.values(n)) if (v && typeof v === 'object') stack.push(v);
    }
  }
  return out;
}

function nodeTypes(n) {
  const t = n && n['@type'];
  if (!t) return [];
  return (Array.isArray(t) ? t : [t]).map((x) => String(x));
}

function hasType(n, re) {
  return nodeTypes(n).some((t) => re.test(t));
}

// ---------------------------------------------------------------------------
// Section model: approximate H2/H3 section bodies by locating heading texts
// inside the visible-text stream in document order.
// ---------------------------------------------------------------------------

function sectionize(doc) {
  if (!doc || !Array.isArray(doc.headings) || typeof doc.text !== 'string' || !doc.text) return [];
  const text = doc.text;
  const marks = [];
  let cursor = 0;
  for (const h of doc.headings) {
    const t = collapseWs(h && h.text);
    if (!t || t.length < 2) continue;
    const idx = text.indexOf(t, cursor);
    if (idx === -1) continue;
    marks.push({ level: h.level, text: t, id: h.id || null, start: idx, headEnd: idx + t.length });
    cursor = idx + t.length;
  }
  const out = [];
  for (let i = 0; i < marks.length; i++) {
    const end = i + 1 < marks.length ? marks[i + 1].start : text.length;
    const body = text.slice(marks[i].headEnd, end);
    out.push({
      level: marks[i].level, text: marks[i].text, id: marks[i].id,
      body, words: wordsOf(body).length,
    });
  }
  return out;
}

function h2Sections(doc) {
  return sectionize(doc).filter((s) => s.level === 2);
}

// ---------------------------------------------------------------------------
// Brand / primary entity
// ---------------------------------------------------------------------------

function brandOf(ctx) {
  const biz = ctx && ctx.options && ctx.options.business;
  if (biz && biz.name && collapseWs(biz.name)) return collapseWs(biz.name);
  const home = homepageOf(ctx);
  const title = home && home.doc && home.doc.title ? String(home.doc.title.text || '') : '';
  const parts = title.split(/\s*[|–—-]\s*/).filter((s) => collapseWs(s));
  if (parts.length >= 2) return collapseWs(parts[parts.length - 1]);
  return null;
}

function brandTokens(brand) {
  return wordsOf(String(brand || '').toLowerCase()).filter((w) => w.length >= 3);
}

function mentionsBrand(text, brand) {
  if (!brand) return true;
  const t = String(text || '').toLowerCase();
  if (t.includes(brand.toLowerCase())) return true;
  const toks = brandTokens(brand);
  return toks.length > 0 && toks.some((w) => t.includes(w));
}

// ---------------------------------------------------------------------------
// Raw HTML sampling (disk-cache backed: same default UA as the crawler).
// Small caps everywhere — checkers must stay cheap.
// ---------------------------------------------------------------------------

const HTML_CACHE = new Map();

async function getHtml(url) {
  if (HTML_CACHE.has(url)) return HTML_CACHE.get(url);
  let body = null;
  try {
    const res = await fetchUrl(url, { timeoutMs: 12000, maxBytes: 2_500_000 });
    body = res && res.status === 200 && typeof res.body === 'string' ? res.body : null;
  } catch {
    body = null;
  }
  if (HTML_CACHE.size > 150) HTML_CACHE.clear();
  HTML_CACHE.set(url, body);
  return body;
}

function loadDom(html) {
  try {
    return cheerio.load(html);
  } catch {
    return null;
  }
}

async function sampleDoms(pages, cap) {
  const out = [];
  for (const p of (pages || []).slice(0, cap)) {
    const html = await getHtml(p.url);
    if (!html) continue;
    const $ = loadDom(html);
    if ($) out.push({ page: p, $ , html });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

function parseDate(v) {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

function jsonLdModified(doc) {
  let best = null;
  for (const n of jsonLdNodes(doc)) {
    for (const k of ['dateModified', 'datePublished']) {
      const d = parseDate(n[k]);
      if (d && (!best || d > best)) best = d;
    }
  }
  return best;
}

function sitemapLastmodMap(ctx) {
  const norm = normOf(ctx);
  const m = new Map();
  for (const sm of crawlOf(ctx).sitemaps || []) {
    for (const e of (sm && sm.entries) || []) {
      if (!e || !e.loc) continue;
      const d = parseDate(e.lastmod);
      if (d) m.set(norm(e.loc), d);
    }
  }
  return m;
}

function daysAgo(d) {
  return Math.round((Date.now() - d.getTime()) / 86400000);
}

// ---------------------------------------------------------------------------
// Text analytics
// ---------------------------------------------------------------------------

function sentencesOf(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => collapseWs(s))
    .filter((s) => wordsOf(s).length >= 3);
}

const QUESTION_HEAD_RE = /^(what|how|why|when|where|who|which|can|do|does|did|is|are|should|will|would|could)\b|\?\s*$/i;
const PRONOUN_OPEN_RE = /^(It|This|They|These|Those|The latter|The company|As mentioned)\b/;
const HEDGE_OPEN_RE = /\b(it depends|in this (article|post|guide|blog)|welcome to|before we (get|dive|start)|let'?s dive|read on to|as you (may|might) know)\b/i;
const ACTION_VERB_RE = /\b(call|book|get|use|choose|install|apply|contact|order|buy|start|run|build|measure|check|compare|visit|schedule|request|save|fix|repair|clean|replace|upgrade|deliver|serve|offer|provide|include)\b/i;

function properNounIn(text) {
  const words = wordsOf(text);
  for (let i = 1; i < words.length; i++) {
    const w = words[i].replace(/^[("'“]+/, '');
    if (/^[A-Z][a-z]{2,}/.test(w) || /^[A-Z]{2,6}$/.test(w)) return true;
  }
  return false;
}

function boilerplateRatio(doc) {
  if (!doc || !doc.wordCount) return null;
  let chrome = 0;
  for (const l of doc.links || []) {
    if (l && ['nav', 'header', 'footer', 'aside'].includes(l.position)) {
      chrome += wordsOf(l.text).length;
    }
  }
  const total = doc.wordCount + chrome === 0 ? 1 : doc.wordCount;
  const ratio = chrome / Math.max(1, total);
  return Math.min(1, Math.round(ratio * 1000) / 1000);
}

function namedEntitiesOf(text) {
  const set = new Set();
  const t = String(text || '');
  const multi = t.match(/\b[A-Z][A-Za-z0-9&.'-]+(?:\s+[A-Z][A-Za-z0-9&.'-]+)+\b/g) || [];
  for (const m of multi) set.add(m);
  const acronyms = t.match(/\b[A-Z]{2,6}\b/g) || [];
  for (const a of acronyms) if (!/^(THE|AND|FOR|NOT|ALL|OUR|YOU|GET|NEW|TOP)$/.test(a)) set.add(a);
  return set;
}

// ===========================================================================
// Checkers
// ===========================================================================

export const checkers = {};

// ---------------------------------------------------------------------------
// 317–328 Crawler access — retrieval eligibility gates everything
// ---------------------------------------------------------------------------

checkers[317] = async (ctx) => {
  const map = botMap(ctx);
  if (map.size === 0) {
    return R(317, 'needs_data',
      'No per-bot access data in crawl (crawl.botAccess empty). Re-crawl to simulate the 8 retrieval UAs: '
      + RETRIEVAL_BOTS.join(', ') + '. Any of them under Disallow: / = zero citation eligibility on that engine.');
  }
  const blocked = [];
  const waf = [];
  const okBots = [];
  const untested = [];
  for (const bot of RETRIEVAL_BOTS) {
    const e = botEntry(map, bot);
    if (!e) { untested.push(bot); continue; }
    if (e.allowedByRobots === false) blocked.push(bot);
    else if (typeof e.fetchStatus === 'number' && e.fetchStatus >= 400 && e.fetchStatus < 500) {
      waf.push(`${bot} (HTTP ${e.fetchStatus})`);
    } else okBots.push(bot);
  }
  const metrics = { retrievalBotsAllowed: okBots.length, retrievalBotsBlocked: blocked.length, wafBlocked: waf.length };
  if (blocked.length || waf.length) {
    const parts = [];
    if (blocked.length) parts.push(`robots.txt blocks retrieval bots: ${blocked.join(', ')} — zero citation eligibility on those engines`);
    if (waf.length) parts.push(`WAF/edge blocks despite robots allow (homepage 4xx under bot UA): ${waf.join(', ')} — silent invisibility that no Search Console report surfaces`);
    return R(317, 'fail', parts.join('. ') + '.', blocked.concat(waf).map((b) => ({ url: crawlOf(ctx).startUrl || '', note: b })), metrics);
  }
  const note = untested.length ? ` (${untested.join(', ')} not simulated in this crawl)` : '';
  return R(317, 'pass', `All simulated retrieval bots allowed by robots.txt and served 200 on the homepage: ${okBots.join(', ')}${note}.`, [], metrics);
};

checkers[318] = async (ctx) => {
  const map = botMap(ctx);
  if (map.size === 0) return R(318, 'needs_data', 'No crawl.botAccess data; cannot inventory training-token robots state. Tokens to decide per-token with a written reason, reviewed quarterly: ' + TRAINING_BOTS.join(', ') + '.');
  const allowed = [];
  const blocked = [];
  for (const bot of TRAINING_BOTS) {
    const e = botEntry(map, bot);
    if (!e) continue;
    (e.allowedByRobots === false ? blocked : allowed).push(bot);
  }
  const inventory = `Training-bot inventory — allowed: [${allowed.join(', ') || 'none'}]; blocked: [${blocked.join(', ') || 'none'}].`;
  const metrics = { trainingAllowed: allowed.length, trainingBlocked: blocked.length };
  // Accident heuristic: exactly one token diverging from the other six suggests
  // an unintended rule rather than a written per-token policy.
  const total = allowed.length + blocked.length;
  if (total >= 5 && (allowed.length === 1 || blocked.length === 1)) {
    const odd = allowed.length === 1 ? allowed[0] : blocked[0];
    return R(318, 'warn', `${inventory} ${odd} diverges from every other training token — this pattern usually indicates an accidental rule, not a decision. Blocking training bots does not reduce live citation eligibility (that is checks 317/322) but does reduce ungrounded-answer presence. Record a written per-token reason and review quarterly.`, [], metrics);
  }
  return R(318, 'pass', `${inventory} The Allow/Disallow policy is the owner's call — blocking these does not affect live citation eligibility, only presence in ungrounded (training-derived) answers. Keep a written per-token reason, reviewed quarterly.`, [], metrics);
};

checkers[319] = async (ctx) => {
  const e = botEntry(botMap(ctx), 'Google-Extended');
  if (!e) return R(319, 'needs_data', 'Google-Extended not simulated in this crawl. Check robots.txt for a User-agent: Google-Extended group. Blocking it does NOT remove the site from AI Overviews — it only governs Gemini model training.');
  if (e.allowedByRobots === false) {
    return R(319, 'warn',
      'robots.txt blocks Google-Extended. Common misconception: this is NOT an AI Overviews opt-out. Google-Extended only governs Gemini model training; AI Overviews eligibility follows normal Google indexing and snippet controls (Search Console AI-features control, nosnippet). If this block was added as an "AI opt-out", the assumption is false — the site still appears in AI Overviews while Gemini training access is cut for no articulated reason. Keep the block only as a deliberate, documented Gemini-training decision (check 318).');
  }
  return R(319, 'pass', 'Google-Extended is allowed by robots.txt — no misconceived "AI Overviews opt-out" block present. (Blocking it would only govern Gemini training anyway.)');
};

checkers[320] = async (ctx) => {
  const pages = htmlPages(ctx);
  if (!pages.length) return R(320, 'needs_data', 'No HTML pages crawled; cannot scan for nosnippet/max-snippet:0/data-nosnippet.');
  const results = [];
  const doms = await sampleDoms(pages, 10);
  const domByUrl = new Map(doms.map((d) => [d.page.url, d]));
  for (const p of pages) {
    const problems = [];
    const metaC = p.doc && p.doc.metaRobots ? String(p.doc.metaRobots.content || '') : '';
    if (/\bnosnippet\b/i.test(metaC)) problems.push('meta robots nosnippet');
    if (/max-snippet\s*:\s*0\b/i.test(metaC)) problems.push('meta robots max-snippet:0');
    const xrt = [headerVal(p, 'x-robots-tag'), p.doc ? p.doc.xRobotsTag : null].filter(Boolean).join(',');
    if (/\bnosnippet\b/i.test(xrt)) problems.push('X-Robots-Tag nosnippet');
    if (/max-snippet\s*:\s*0\b/i.test(xrt)) problems.push('X-Robots-Tag max-snippet:0');
    const dom = domByUrl.get(p.url);
    if (dom) {
      const n = dom.$('[data-nosnippet]').length;
      if (n > 0) problems.push(`${n} data-nosnippet element(s) in body HTML`);
    }
    if (problems.length) {
      results.push(R(320, 'fail',
        `${shortPath(p.url)}: ${problems.join('; ')} — this removes the text from regular snippets AND all AI surfaces at once (all-or-nothing). The targeted Google lever is the Search Console AI-features control (June 2026 rollout).`,
        [{ url: p.url, note: problems.join('; ') }]));
    } else {
      results.push(R(320, 'pass', `${shortPath(p.url)}: no nosnippet/max-snippet:0/data-nosnippet.`));
    }
  }
  return results;
};

checkers[321] = async (ctx) => {
  const home = homepageOf(ctx) || (crawlOf(ctx).pages || [])[0];
  const cfRay = headerVal(home, 'cf-ray');
  const server = String(headerVal(home, 'server') || '').toLowerCase();
  const onCf = Boolean(cfRay) || server.includes('cloudflare');
  if (onCf) {
    return R(321, 'needs_data',
      `Site IS behind Cloudflare (${cfRay ? 'cf-ray: ' + cfRay : 'server: cloudflare'}). Audit against the September 15 2026 default-block change: Cloudflare buckets AI traffic into search/agent/training, defaults agent+training to BLOCKED on new sites and free-tier zones, and applies the most-restrictive declared behavior to multi-purpose crawlers — which can catch Googlebot, Bingbot and Applebot. Dashboard path: Cloudflare → Security → Bots → AI Scrapers and Crawlers. Set search and agent buckets to Allow, screenshot the state, and re-check after Sept 15 2026.`,
      [], { cloudflare: true });
  }
  return R(321, 'pass',
    'No Cloudflare signature detected (no cf-ray header, server header is not cloudflare) — the Sept 15 2026 Cloudflare AI-crawler default-block change does not apply. Re-run this check if the site later moves behind Cloudflare or another bot-managing CDN.',
    [], { cloudflare: false });
};

checkers[322] = async (ctx) => {
  const map = botMap(ctx);
  if (map.size === 0) return R(322, 'needs_data', 'No crawl.botAccess data. Filter 30 days of edge logs by UA token; expect non-zero 200s from OAI-SearchBot, PerplexityBot, Claude-SearchBot, Bingbot. Zero hits or all-4xx = silently blocked, and nothing in Search Console reports it.');
  const bad = [];
  const good = [];
  for (const bot of RETRIEVAL_BOTS) {
    const e = botEntry(map, bot);
    if (!e || e.allowedByRobots !== true) continue;
    const s = e.fetchStatus;
    if (s === 0 || (typeof s === 'number' && s >= 400 && s < 500)) bad.push(`${bot} → ${s === 0 ? 'connection blocked' : 'HTTP ' + s}`);
    else if (typeof s === 'number') good.push(`${bot} → ${s}`);
  }
  if (bad.length) {
    return R(322, 'fail',
      `robots.txt allows these retrieval bots but the edge blocks their fetches (WAF/bot management): ${bad.join('; ')}. This is silent invisibility — Search Console never reports it. Fix the WAF/CDN rule, then confirm with 30 days of edge logs filtered by UA token (expect non-zero 200s).`,
      bad.map((b) => ({ url: crawlOf(ctx).startUrl || '', note: b })), { botsBlockedAtEdge: bad.length });
  }
  if (!good.length) return R(322, 'needs_data', 'Retrieval bots were not fetch-tested in this crawl. Filter 30 days of edge logs by UA token (OAI-SearchBot, PerplexityBot, Claude-SearchBot, Bingbot); zero hits or all-4xx = blocked.');
  return R(322, 'pass', `Homepage fetch succeeded under every allowed retrieval-bot UA: ${good.join('; ')}. For full assurance still review 30 days of edge logs per UA token (a single synthetic fetch cannot see rate-based blocking).`, [], { botsTested: good.length });
};

checkers[323] = async (ctx) => {
  const map = botMap(ctx);
  const observed = RETRIEVAL_BOTS
    .map((b) => { const e = botEntry(map, b); return e && e.fetchStatus != null ? `${b}:${e.fetchStatus}` : null; })
    .filter(Boolean).join(', ');
  return R(323, 'needs_data',
    `Requires 30 days of edge/CDN logs grouped by UA token. Threshold: a sustained 429 rate above ~2% on OAI-SearchBot / PerplexityBot / Claude-SearchBot / Bingbot is a rate-limit config bug, not protection — fix the limiter, don't wait it out. On-site signal from this crawl (single fetch per UA): ${observed || 'none captured'}${/(:429)/.test(observed) ? ' — a 429 already appears on a single probe, which almost guarantees the sustained rate exceeds 2%' : ''}.`);
};

checkers[324] = async (ctx) => {
  return R(324, 'needs_data',
    'Requires WAF/CDN config review: allow-list crawlers by verified IP + UA, never UA alone (UA strings are trivially spoofed, so UA-only allow rules get abused and then over-tightened). OpenAI (https://openai.com/searchbot.json), Anthropic, Perplexity (https://www.perplexity.com/perplexitybot.json) and Microsoft/Bing all publish machine-readable IP ranges — sync them on a schedule. On-site we can only observe UA-level outcomes (see checks 317/322); IP-verification rules live in the WAF.');
};

checkers[325] = async (ctx) => {
  const home = homepageOf(ctx);
  if (!home || !home.doc) return R(325, 'needs_data', 'No parsed homepage available to compare against a bot-UA fetch.');
  const normalWords = home.doc.wordCount || 0;
  let res = null;
  try {
    res = await fetchUrl(home.url, {
      userAgent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot',
      timeoutMs: 15000, maxBytes: 2_500_000,
    });
  } catch { res = null; }
  if (!res || res.error || typeof res.body !== 'string' || !res.body) {
    return R(325, 'needs_data', `Could not fetch the homepage under an OAI-SearchBot UA (${res && (res.error || 'HTTP ' + res.status) || 'fetch failed'}). Manual test: curl -A "OAI-SearchBot/1.0" and inspect — a consent shell instead of article text means the page cannot be cited.`);
  }
  if (res.status >= 400) {
    return R(325, 'fail', `Homepage returned HTTP ${res.status} under an OAI-SearchBot UA while the normal UA got content — bot-targeted blocking (see also check 322).`, [{ url: home.url, note: `HTTP ${res.status} under OAI-SearchBot UA` }]);
  }
  const botDoc = parsePage(home.url, res.body);
  const botWords = botDoc.wordCount || 0;
  const ratio = normalWords > 0 ? botWords / normalWords : null;
  const metrics = { normalWords, botUaWords: botWords, ratio: ratio == null ? null : Math.round(ratio * 100) / 100 };
  if (ratio != null && ratio < 0.25 && normalWords >= 100) {
    return R(325, 'fail', `Consent-wall behavior: homepage under an OAI-SearchBot UA exposes only ${botWords} visible words vs ${normalWords} under the normal UA (${Math.round(ratio * 100)}% < 25%). Retrieval bots get a consent shell, so the content cannot be quoted or cited.`, [{ url: home.url, note: `${botWords}/${normalWords} words under bot UA` }], metrics);
  }
  return R(325, 'pass', `No consent wall for retrieval bots: OAI-SearchBot UA sees ${botWords} visible words vs ${normalWords} normal (${ratio == null ? 'n/a' : Math.round(ratio * 100) + '%'}).`, [], metrics);
};

checkers[326] = async (ctx) => {
  let smUrls = 0;
  for (const sm of crawlOf(ctx).sitemaps || []) smUrls += sm && sm.urlCount ? sm.urlCount : 0;
  return R(326, 'needs_data',
    `Requires Bing Webmaster Tools (Site Explorer → indexed page count). Compare against the sitemap URL count — this crawl found ${smUrls} sitemap URLs. Threshold: a gap over 15% is a problem, because ChatGPT retrieval remains partly Bing-dependent and Copilot is fully Bing — pages missing from Bing's index are invisible to those engines regardless of Google status.`,
    [], { sitemapUrlCount: smUrls });
};

checkers[327] = async (ctx) => {
  return R(327, 'needs_data',
    'Requires Bing Webmaster Tools (IndexNow panel) or server config: verify an IndexNow key file is hosted and pings fire on publish/update. IndexNow is the fastest documented path to Bing/Copilot freshness — and Copilot is fully Bing-backed. This crawl cannot see the key file without knowing its name; check your CMS/SEO plugin settings (most support IndexNow natively).');
};

checkers[328] = async (ctx) => {
  const host = (() => { try { return new URL(crawlOf(ctx).startUrl || '').hostname; } catch { return 'your-domain'; } })();
  return R(328, 'needs_data',
    `Requires a manual Brave Search query: run site:${host} on search.brave.com. Claude's web results overlap heavily with Brave Search — if the site: query returns near-nothing, Claude citation odds are low regardless of on-page work. Remedy path: Brave indexes the open web plus the Web Discovery Project; ensure the site is crawlable (check 317) and internally linked (check 332), then re-test.`);
};

// ---------------------------------------------------------------------------
// 329–338 Rendering and parsability
// ---------------------------------------------------------------------------

function ssrSamples(ctx) {
  const out = [];
  for (const p of htmlPages(ctx)) {
    const d = p.renderDelta;
    if (d && typeof d.renderedWords === 'number' && d.renderedWords > 0 && typeof d.rawWords === 'number') {
      out.push({ page: p, ratio: d.rawWords / d.renderedWords, raw: d.rawWords, rendered: d.renderedWords });
    }
  }
  return out;
}

checkers[329] = async (ctx) => {
  const samples = ssrSamples(ctx);
  if (!samples.length) {
    return R(329, 'needs_data',
      'No rendered sample available (Chromium not configured — set CHROMIUM_PATH and re-crawl with renderSample:true). Why it matters: per Vercel\'s crawler-log analysis GPTBot fetched JS files but never executed them, and ClaudeBot downloaded JS and never executed it — OpenAI, Anthropic and Perplexity crawlers do NOT render JavaScript; only Googlebot renders reliably. Main content must be in server HTML.');
  }
  const worst = samples.reduce((a, b) => (a.ratio <= b.ratio ? a : b));
  const bad = samples.filter((s) => s.ratio < 0.75);
  const soft = samples.filter((s) => s.ratio >= 0.75 && s.ratio < 0.9);
  const metrics = { sampled: samples.length, worstRatio: Math.round(worst.ratio * 100) / 100 };
  if (bad.length) {
    return R(329, 'fail',
      `Main content is NOT shipped in server HTML on ${bad.length}/${samples.length} rendered samples (raw/rendered word ratio < 0.75; worst ${Math.round(worst.ratio * 100)}% on ${shortPath(worst.page.url)}). GPTBot/ClaudeBot/PerplexityBot do not execute JS — that content is invisible to every AI retrieval crawler except Googlebot. P0 SSR remediation.`,
      bad.map((s) => ({ url: s.page.url, note: `raw ${s.raw} / rendered ${s.rendered} words = ${Math.round(s.ratio * 100)}%` })), metrics);
  }
  if (soft.length) {
    return R(329, 'warn', `Server HTML carries most but not all content: ${soft.length}/${samples.length} samples between 75% and 90% raw/rendered words (worst ${Math.round(worst.ratio * 100)}%). Non-Google AI crawlers never see the JS-injected remainder.`, soft.map((s) => ({ url: s.page.url, note: `${Math.round(s.ratio * 100)}%` })), metrics);
  }
  return R(329, 'pass', `Main content ships in server HTML: raw/rendered visible-word ratio ≥ 0.90 on all ${samples.length} rendered samples (worst ${Math.round(worst.ratio * 100)}%).`, [], metrics);
};

checkers[330] = async (ctx) => {
  const samples = ssrSamples(ctx);
  if (!samples.length) {
    return R(330, 'needs_data', 'SSR ratio needs the render sample (raw-HTML visible words ÷ rendered-DOM visible words per template; ≥0.90 pass, <0.75 = P0 remediation). Enable Chromium (CHROMIUM_PATH) and re-crawl with renderSample:true.');
  }
  const rows = samples.map((s) => ({ url: s.page.url, note: `ratio ${Math.round(s.ratio * 100)}% (raw ${s.raw}, rendered ${s.rendered})` }));
  const min = Math.min(...samples.map((s) => s.ratio));
  const avg = samples.reduce((a, s) => a + s.ratio, 0) / samples.length;
  const metrics = { sampled: samples.length, minRatio: Math.round(min * 100) / 100, avgRatio: Math.round(avg * 100) / 100 };
  if (min < 0.75) return R(330, 'fail', `SSR ratio below 0.75 on at least one template (min ${Math.round(min * 100)}%, avg ${Math.round(avg * 100)}% across ${samples.length} samples) — P0 server-side-rendering remediation.`, rows, metrics);
  if (min < 0.9) return R(330, 'warn', `SSR ratio between 0.75 and 0.90 (min ${Math.round(min * 100)}%, avg ${Math.round(avg * 100)}%). Target ≥0.90 per template.`, rows, metrics);
  return R(330, 'pass', `SSR ratio ≥ 0.90 on all ${samples.length} rendered samples (min ${Math.round(min * 100)}%, avg ${Math.round(avg * 100)}%).`, rows, metrics);
};

checkers[331] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(331, 'needs_data', 'No content pages to scan for JS-hydrated hidden content.');
  const doms = await sampleDoms(pages, 8);
  if (!doms.length) return R(331, 'needs_data', 'Could not re-read raw HTML for any content page (cache/fetch unavailable).');
  const results = [];
  for (const { page, $ } of doms) {
    const issues = [];
    let tplWords = 0;
    $('template').each((i, el) => { tplWords += wordsOf($(el).text()).length; });
    if (tplWords > 30) issues.push(`${tplWords} words inside <template> tags (invisible to non-rendering crawlers)`);
    let hiddenWords = 0;
    $('[hidden], [aria-hidden="true"]').each((i, el) => {
      const cls = String($(el).attr('class') || '');
      if (/nav|menu|drawer|modal|dialog|dropdown|cookie|banner/i.test(cls)) return;
      hiddenWords += wordsOf($(el).text()).length;
    });
    if (hiddenWords > 40) issues.push(`${hiddenWords} words inside hidden/aria-hidden containers`);
    let emptyDataSrc = 0;
    $('[data-src], [data-lazy], [data-content-url]').each((i, el) => {
      const t = collapseWs($(el).text());
      if (t.length < 10) emptyDataSrc += 1;
    });
    if (emptyDataSrc > 2) issues.push(`${emptyDataSrc} empty data-src/data-lazy containers awaiting JS hydration`);
    if (issues.length) {
      results.push(R(331, 'warn', `${shortPath(page.url)}: answer content parked behind JS hydration — ${issues.join('; ')}. Static-in-DOM accordions are fine; content that only exists after hydration is invisible to GPTBot/ClaudeBot/PerplexityBot.`, [{ url: page.url, note: issues.join('; ') }]));
    } else {
      results.push(R(331, 'pass', `${shortPath(page.url)}: no template-tag/hidden/hydration-pending content detected.`));
    }
  }
  return results;
};

checkers[332] = async (ctx) => {
  const norm = normOf(ctx);
  const pages = htmlPages(ctx);
  if (!pages.length) return R(332, 'needs_data', 'No crawled pages to build the internal link graph from.');
  const linked = new Set();
  for (const p of pages) {
    for (const l of (p.doc && p.doc.links) || []) {
      if (l && l.internal && l.href) linked.add(norm(l.href));
    }
  }
  for (const p of pages) if (p.depth === 0) linked.add(norm(p.url));
  const orphans = [];
  let sitemapUrls = 0;
  outer: for (const sm of crawlOf(ctx).sitemaps || []) {
    for (const e of (sm && sm.entries) || []) {
      if (!e || !e.loc) continue;
      sitemapUrls += 1;
      if (sitemapUrls > 2000) break outer;
      const n = norm(e.loc);
      if (!linked.has(n)) orphans.push(e.loc);
    }
  }
  const metrics = { internalLinkTargets: linked.size, sitemapUrlsChecked: Math.min(sitemapUrls, 2000), orphanCount: orphans.length };
  if (orphans.length) {
    return R(332, 'warn',
      `${orphans.length} sitemap URL(s) are never referenced by a raw <a href> on any crawled page — orphan content AI crawlers can only reach via the sitemap (many retrieval bots don't read sitemaps at all). Every content item must be reachable via a crawlable <a href> in raw HTML.`,
      orphans.slice(0, AFFECTED_CAP).map((u) => ({ url: u, note: 'in sitemap, zero internal <a href> found' })), metrics);
  }
  return R(332, 'pass', `All ${metrics.sitemapUrlsChecked} checked sitemap URLs are reachable via raw <a href> internal links (${linked.size} distinct link targets in the graph).`, [], metrics);
};

checkers[333] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(333, 'needs_data', 'No content pages to evaluate for semantic markup.');
  const doms = await sampleDoms(pages, 8);
  const domByUrl = new Map(doms.map((d) => [d.page.url, d]));
  const results = [];
  for (const p of pages) {
    const doc = p.doc;
    const issues = [];
    if (!doc.semantics || !doc.semantics.main) issues.push('no <main>');
    if (!doc.semantics || !doc.semantics.article) {
      if ((doc.wordCount || 0) > 600) issues.push('no <article> on a long-form page');
    }
    const h23 = (doc.headings || []).filter((h) => h.level >= 1 && h.level <= 3).length;
    if (h23 === 0) issues.push('no real <h1>–<h3> headings');
    const dom = domByUrl.get(p.url);
    let divTables = 0;
    if (dom) {
      dom.$('div[class*="table"], div[class*="grid"]').each((i, el) => {
        const $el = dom.$(el);
        if ($el.find('table').length) return;
        if ($el.children().length >= 6 && wordsOf($el.text()).length >= 12) divTables += 1;
      });
      if (divTables > 0) issues.push(`${divTables} div-based table/grid emulation(s) with no real <table>`);
    }
    if (issues.length) {
      results.push(R(333, 'warn', `${shortPath(p.url)}: weak semantics — ${issues.join('; ')}. Real <main>/<article>/<h1>–<h3>/<table>/<ul> are what text-extraction pipelines segment on; grid-emulated tables and pseudo-lists lose their structure entirely.`, [{ url: p.url, note: issues.join('; ') }]));
    } else {
      results.push(R(333, 'pass', `${shortPath(p.url)}: semantic structure present (main/headings${(doc.tables || []).length ? '/real tables' : ''}).`));
    }
  }
  return results;
};

checkers[334] = async (ctx) => {
  const pages = htmlPages(ctx).filter((p) => (p.doc.tables || []).length > 0);
  if (!pages.length) return R(334, 'not_applicable', 'No <table> elements found on crawled pages.');
  const doms = await sampleDoms(pages, 8);
  const domByUrl = new Map(doms.map((d) => [d.page.url, d]));
  const results = [];
  for (const p of pages) {
    const tables = p.doc.tables || [];
    const weak = tables.filter((t) => !t.hasThead && !t.hasThScope);
    const dom = domByUrl.get(p.url);
    let imgsInTables = 0;
    if (dom) imgsInTables = dom.$('table img').length;
    const issues = [];
    if (weak.length) issues.push(`${weak.length}/${tables.length} table(s) with neither <thead> nor <th scope> — a markdown/text converter loses the header row`);
    if (imgsInTables > 0) issues.push(`${imgsInTables} <img> inside tables (numbers/ratings as images are unparseable facts)`);
    if (issues.length) {
      results.push(R(334, 'warn', `${shortPath(p.url)}: ${issues.join('; ')}. Requirement: <thead>, <th scope>, one fact per cell, no images-of-numbers.`, [{ url: p.url, note: issues.join('; ') }]));
    } else {
      results.push(R(334, 'pass', `${shortPath(p.url)}: all ${tables.length} table(s) carry <thead>/<th scope> headers${dom ? ' and contain no images' : ''}.`));
    }
  }
  return results;
};

checkers[335] = async (ctx) => {
  const pages = priorityPages(ctx);
  if (!pages.length) return R(335, 'needs_data', 'No priority pages found. Protocol: run every priority page through a text-extraction proxy (https://r.jina.ai/<url>) and read the output — that is roughly what the model sees; confirm boilerplate is minimal and the answer sits in the first ~30%.');
  const rows = [];
  let sum = 0; let n = 0;
  for (const p of pages) {
    const r = boilerplateRatio(p.doc);
    if (r == null) continue;
    sum += r; n += 1;
    rows.push({ url: p.url, note: `chrome-link-text ratio ≈ ${(r * 100).toFixed(1)}%` });
  }
  const avg = n ? sum / n : 0;
  const metrics = { pages: n, avgBoilerplateRatio: Math.round(avg * 1000) / 1000 };
  const proxyNote = 'Still worth one manual pass per template through https://r.jina.ai/<url> to read exactly what models extract and confirm the answer appears in the first ~30%.';
  if (avg > 0.3) {
    return R(335, 'warn', `Approximate boilerplate share is high: nav/header/footer/aside link text ≈ ${(avg * 100).toFixed(1)}% of visible words on priority pages (target < 30%). Heavy chrome depresses information-per-token in extraction. ${proxyNote}`, rows, metrics);
  }
  return R(335, 'pass', `Boilerplate approximation looks clean: chrome link text ≈ ${(avg * 100).toFixed(1)}% of visible words across ${n} priority pages (< 30%). ${proxyNote}`, rows, metrics);
};

checkers[336] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(336, 'needs_data', 'No article-template pages to measure. Target: boilerplate ÷ total extracted tokens under 0.30.');
  const offenders = [];
  let sum = 0; let n = 0;
  for (const p of pages) {
    const r = boilerplateRatio(p.doc);
    if (r == null) continue;
    sum += r; n += 1;
    if (r > 0.3) offenders.push({ url: p.url, note: `≈${(r * 100).toFixed(1)}% boilerplate` });
  }
  const avg = n ? sum / n : 0;
  const metrics = { pages: n, avgBoilerplateRatio: Math.round(avg * 1000) / 1000, over30pct: offenders.length };
  if (offenders.length) {
    return R(336, 'warn', `${offenders.length}/${n} content pages exceed the 0.30 boilerplate ceiling (approximated as nav/header/footer/aside link words ÷ visible words; site avg ${(avg * 100).toFixed(1)}%). Trim chrome, related-links blocks and repeated CTAs on article templates.`, offenders, metrics);
  }
  return R(336, 'pass', `All ${n} content pages under the 0.30 boilerplate ratio (avg ${(avg * 100).toFixed(1)}%).`, [], metrics);
};

checkers[337] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(337, 'needs_data', 'No content pages found to inspect canonical URLs.');
  const offenders = [];
  for (const p of pages) {
    const cano = p.doc.canonical && (p.doc.canonical.absolute || p.doc.canonical.href);
    const target = cano || p.url;
    try {
      if (new URL(target, p.url).search) offenders.push({ url: p.url, note: `canonical carries query params: ${target}` });
    } catch { /* unparseable canonical — other checks cover it */ }
  }
  if (offenders.length) {
    return R(337, 'warn', `${offenders.length} content page(s) have query parameters in their canonical URL. Citation-earning assets need canonical, non-parameterized, stable URLs — parameterized citations fragment and rot. Crawl them monthly for 200 status.`, offenders, { parameterizedCanonicals: offenders.length });
  }
  return R(337, 'pass', `All ${pages.length} content pages expose clean, non-parameterized canonical URLs.`);
};

// 338 intentionally not implemented here (X-Robots-Tag on JSON endpoints —
// endpoint inventory unavailable from an HTML crawl); registry default applies.

// ---------------------------------------------------------------------------
// 339–351 Retrieval mechanics — chunk-level hygiene
// ---------------------------------------------------------------------------

checkers[339] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(339, 'needs_data', 'No content pages to test for section self-containment. Manual test: copy one H2/H3 section alone into a blank doc and ask a cold reader what it is about.');
  const brand = brandOf(ctx);
  let pronounHits = 0; let missingEntity = 0; let sections = 0;
  const notes = [];
  for (const p of pages) {
    for (const ha of p.doc.headingAnswers || []) {
      sections += 1;
      if (PRONOUN_OPEN_RE.test(collapseWs(ha.firstWords))) {
        pronounHits += 1;
        if (notes.length < AFFECTED_CAP) notes.push({ url: p.url, note: `"${collapseWs(ha.heading).slice(0, 60)}" opens with a cross-chunk pronoun` });
      }
    }
    if (brand) {
      for (const s of h2Sections(p.doc)) {
        if (!mentionsBrand(s.text + ' ' + s.body, brand)) missingEntity += 1;
      }
    }
  }
  const metrics = { sectionsChecked: sections, pronounOpeners: pronounHits, sectionsMissingEntity: missingEntity };
  if (pronounHits + missingEntity > 0) {
    return R(339, 'warn', `Self-containment proxies flag ${pronounHits} section(s) opening on a dangling pronoun and ${missingEntity} H2 block(s) never naming the primary entity — those chunks are not independently comprehensible when retrieved alone (the unit of competition is the passage: only ~37.9% of AI-Overview-cited URLs rank in the organic top 10, Ahrefs Jan 2026). Also run the cold-read test: one section, blank doc, cold reader.`, notes, metrics);
  }
  return R(339, 'pass', `Automated proxies clean across ${sections} H2/H3 sections (no pronoun openers, entity named in H2 blocks). Confirm with the cold-read test: copy a single section into a blank doc and hand it to someone cold.`, [], metrics);
};

checkers[340] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(340, 'needs_data', 'No content pages with sections to scan for section-opening pronouns.');
  const results = [];
  for (const p of pages) {
    const hits = [];
    for (const ha of p.doc.headingAnswers || []) {
      const fw = collapseWs(ha.firstWords);
      if (PRONOUN_OPEN_RE.test(fw)) hits.push(`"${collapseWs(ha.heading).slice(0, 50)}" → "${fw.slice(0, 60)}…"`);
    }
    if (hits.length) {
      results.push(R(340, 'fail', `${shortPath(p.url)}: ${hits.length} section(s) open with It/This/They/These/Those/The latter/The company/As mentioned — a chunk retrieved alone has no antecedent. Target zero. ${hits[0]}`, [{ url: p.url, note: hits.slice(0, 3).join(' | ') }]));
    } else if ((p.doc.headingAnswers || []).length) {
      results.push(R(340, 'pass', `${shortPath(p.url)}: no cross-chunk pronoun openers in ${(p.doc.headingAnswers || []).length} sections.`));
    }
  }
  return results.length ? results : R(340, 'needs_data', 'No H2/H3 sections found on content pages.');
};

checkers[341] = async (ctx) => {
  const brand = brandOf(ctx);
  if (!brand) return R(341, 'needs_data', 'Primary entity unknown — set options.business.name (or a "| Brand" title suffix) so every H2 block can be tested for entity naming (antecedent supply, not keyword stuffing).');
  const pages = contentPages(ctx);
  if (!pages.length) return R(341, 'needs_data', 'No content pages to test for primary-entity naming.');
  const results = [];
  for (const p of pages) {
    const secs = h2Sections(p.doc);
    if (!secs.length) continue;
    const missing = secs.filter((s) => !mentionsBrand(s.text + ' ' + s.body, brand));
    if (missing.length) {
      results.push(R(341, 'warn', `${shortPath(p.url)}: primary entity "${brand}" absent from ${missing.length}/${secs.length} H2 block(s) (e.g. "${missing[0].text.slice(0, 50)}"). Each retrieved chunk needs the entity named once for antecedent supply.`, [{ url: p.url, note: missing.map((s) => s.text.slice(0, 40)).slice(0, 3).join(' | ') }]));
    } else {
      results.push(R(341, 'pass', `${shortPath(p.url)}: "${brand}" named in all ${secs.length} H2 blocks.`));
    }
  }
  return results.length ? results : R(341, 'needs_data', 'No H2 sections detected on content pages.');
};

checkers[342] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(342, 'needs_data', 'No content pages with H2 sections to size (target 200–400 words per H2 section; >800 split, <40 merge).');
  const results = [];
  for (const p of pages) {
    const secs = h2Sections(p.doc);
    if (!secs.length) continue;
    const over = secs.filter((s) => s.words > 800);
    const under = secs.filter((s) => s.words < 40 && s.words > 0);
    const notes = [];
    for (const s of over) notes.push(`"${s.text.slice(0, 40)}" = ${s.words} words (split it)`);
    for (const s of under) notes.push(`"${s.text.slice(0, 40)}" = ${s.words} words (merge it)`);
    if (notes.length) {
      results.push(R(342, 'warn', `${shortPath(p.url)}: ${over.length} H2 section(s) over 800 words and ${under.length} under 40 (target 200–400 words ≈ 250–520 tokens; production RAG chunkers default to 400–512 tokens). ${notes[0]}`, [{ url: p.url, note: notes.slice(0, 3).join(' | ') }], { sections: secs.length, over800: over.length, under40: under.length }));
    } else {
      results.push(R(342, 'pass', `${shortPath(p.url)}: all ${secs.length} H2 sections inside the 40–800 word envelope.`, [], { sections: secs.length }));
    }
  }
  return results.length ? results : R(342, 'needs_data', 'No H2 sections found on content pages.');
};

checkers[343] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(343, 'needs_data', 'No content pages to measure heading-to-answer proximity (answer within 25 words of the heading).');
  const results = [];
  for (const p of pages) {
    const has = p.doc.headingAnswers || [];
    if (!has.length) continue;
    const slow = has.filter((h) => typeof h.wordsToFirstText === 'number' && h.wordsToFirstText > 25);
    if (slow.length) {
      results.push(R(343, 'warn', `${shortPath(p.url)}: ${slow.length}/${has.length} section(s) put ${slow[0].wordsToFirstText}+ words of preamble before the first answer paragraph (e.g. "${collapseWs(slow[0].heading).slice(0, 50)}"). Heading-to-answer proximity ≤25 words is the single most controllable passage variable — cut the throat-clearing.`, [{ url: p.url, note: slow.map((h) => `${collapseWs(h.heading).slice(0, 35)} (+${h.wordsToFirstText}w)`).slice(0, 3).join(' | ') }]));
    } else {
      results.push(R(343, 'pass', `${shortPath(p.url)}: every section answers within 25 words of its heading.`));
    }
  }
  return results.length ? results : R(343, 'needs_data', 'No heading/answer pairs found.');
};

checkers[344] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(344, 'needs_data', 'No content pages to measure sentence/paragraph lengths (avg sentence ≤22 words, paragraphs ≤4 sentences).');
  const results = [];
  for (const p of pages) {
    const paras = (p.doc.paragraphs || []).filter((t) => wordsOf(t).length >= 8);
    if (!paras.length) continue;
    let sentWords = 0; let sentCount = 0; let longParas = 0;
    for (const para of paras) {
      const sents = sentencesOf(para);
      if (sents.length > 4) longParas += 1;
      for (const s of sents) { sentWords += wordsOf(s).length; sentCount += 1; }
    }
    const avg = sentCount ? sentWords / sentCount : 0;
    const metrics = { avgSentenceWords: Math.round(avg * 10) / 10, paragraphsOver4Sentences: longParas, paragraphs: paras.length };
    if (avg > 22 || longParas > paras.length * 0.25) {
      results.push(R(344, 'warn', `${shortPath(p.url)}: avg sentence ${metrics.avgSentenceWords} words (target ≤22) and ${longParas}/${paras.length} paragraphs exceed 4 sentences. Three-clause compounds split badly across chunk boundaries.`, [{ url: p.url, note: `avg ${metrics.avgSentenceWords} w/sentence, ${longParas} long paragraphs` }], metrics));
    } else {
      results.push(R(344, 'pass', `${shortPath(p.url)}: avg sentence ${metrics.avgSentenceWords} words, ${longParas} paragraph(s) over 4 sentences.`, [], metrics));
    }
  }
  return results.length ? results : R(344, 'needs_data', 'No measurable paragraphs found.');
};

checkers[345] = async (ctx) => {
  const pages = htmlPages(ctx).filter((p) => (p.doc.tables || []).length > 0);
  if (!pages.length) return R(345, 'not_applicable', 'No tables on crawled pages — nothing to keep contiguous.');
  const results = [];
  for (const p of pages) {
    const bare = (p.doc.tables || []).filter((t) => !collapseWs(t.precededByText || ''));
    if (bare.length) {
      results.push(R(345, 'warn', `${shortPath(p.url)}: ${bare.length}/${p.doc.tables.length} table(s) have no preceding paragraph — table + caption + interpretive sentence must stay contiguous (never split across a heading boundary or paginated), or the table embeds as an anchorless fragment.`, [{ url: p.url, note: `${bare.length} table(s) without adjacent prose` }]));
    } else {
      results.push(R(345, 'pass', `${shortPath(p.url)}: every table is preceded by contiguous prose.`));
    }
  }
  return results;
};

checkers[346] = async (ctx) => {
  const pages = htmlPages(ctx).filter((p) => (p.doc.tables || []).length > 0);
  if (!pages.length) return R(346, 'not_applicable', 'No tables on crawled pages.');
  const results = [];
  for (const p of pages) {
    const weak = [];
    for (const t of p.doc.tables || []) {
      const pre = collapseWs(t.precededByText || '');
      const ok = wordsOf(pre).length >= 8 && (properNounIn(' ' + pre) || /[A-Z][a-z]+/.test(pre));
      if (!ok) weak.push(pre ? `"${pre.slice(0, 50)}…" (too short/no entities)` : 'no preceding sentence at all');
    }
    if (weak.length) {
      results.push(R(346, 'warn', `${shortPath(p.url)}: ${weak.length}/${p.doc.tables.length} table(s) lack a preceding sentence of ≥8 words naming the entities compared and the dimension of comparison (${weak[0]}). Tables embed poorly without a natural-language anchor.`, [{ url: p.url, note: weak.slice(0, 2).join(' | ') }]));
    } else {
      results.push(R(346, 'pass', `${shortPath(p.url)}: all ${p.doc.tables.length} table(s) anchored by an entity-naming sentence.`));
    }
  }
  return results;
};

checkers[347] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(347, 'needs_data', 'No content pages to scan list items on (each <li> ≥8 words containing a noun).');
  const doms = await sampleDoms(pages, 8);
  if (!doms.length) return R(347, 'needs_data', 'Raw HTML unavailable for list-item analysis (cache/fetch failed).');
  const results = [];
  for (const { page, $ } of doms) {
    const items = [];
    $('main li, article li, li').each((i, el) => {
      if (items.length >= 400) return;
      if ($(el).closest('nav, header, footer').length) return;
      const t = collapseWs($(el).text());
      if (t) items.push(t);
    });
    if (!items.length) continue;
    const thin = items.filter((t) => {
      const w = wordsOf(t);
      const hasNounish = w.some((x) => x.replace(/[^A-Za-z]/g, '').length >= 4);
      return w.length < 8 || !hasNounish;
    });
    const share = thin.length / items.length;
    const metrics = { listItems: items.length, thinItems: thin.length, thinShare: Math.round(share * 100) / 100 };
    if (thin.length && share > 0.3) {
      results.push(R(347, 'warn', `${shortPath(page.url)}: ${thin.length}/${items.length} list items are under 8 words or noun-free (e.g. "${thin[0].slice(0, 40)}"). "Faster"/"Cheaper" fragments are useless when a chunk is retrieved in isolation — each <li> needs ≥8 words containing a noun.`, [{ url: page.url, note: thin.slice(0, 3).map((t) => t.slice(0, 30)).join(' | ') }], metrics));
    } else {
      results.push(R(347, 'pass', `${shortPath(page.url)}: ${items.length - thin.length}/${items.length} content list items are self-contained (≥8 words with a noun).`, [], metrics));
    }
  }
  return results.length ? results : R(347, 'not_applicable', 'No content list items found on sampled pages.');
};

checkers[348] = async (ctx) => {
  const pages = htmlPages(ctx).filter((p) => (p.doc.wordCount || 0) > 1200);
  if (!pages.length) return R(348, 'not_applicable', 'No pages over 1,200 words — the key-facts-block rule does not bind.');
  const results = [];
  const KEY_RE = /\b(key facts|at a glance|quick facts|key takeaways|tl;?dr|in short|summary|highlights|fast facts)\b/i;
  for (const p of pages) {
    const head = wordsOf(p.doc.text).slice(0, 400).join(' ');
    const headingHit = (p.doc.headings || []).slice(0, 6).some((h) => KEY_RE.test(h.text || ''));
    if (KEY_RE.test(head) || headingHit) {
      results.push(R(348, 'pass', `${shortPath(p.url)}: key-facts/summary block present near the top of a ${p.doc.wordCount}-word page.`));
    } else {
      results.push(R(348, 'warn', `${shortPath(p.url)}: ${p.doc.wordCount} words with no 40–60-word "Key facts" block near the top — that block is the highest-probability extraction target on long pages.`, [{ url: p.url, note: `${p.doc.wordCount} words, no key-facts block` }]));
    }
  }
  return results;
};

checkers[349] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(349, 'needs_data', 'No content pages to scan for context-free numbers.');
  const CONTEXT_RE = /(%|percent|\b(19|20)\d{2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\$|€|£|\bbd\b|\busd\b|\beur\b|\bgbp\b|\bper\b|\byear\b|\bmonth\b|\bweek\b|\bday\b|\bhour\b|\bminute\b|\bkm\b|\bmi\b|\bkg\b|\blb\b|\bsq\s?ft\b|\bm2\b|people|customers|reviews|locations|years)/i;
  const results = [];
  for (const p of pages) {
    const bare = [];
    for (const s of sentencesOf(p.doc.text).slice(0, 300)) {
      if (!/\b\d{1,3}(,\d{3})*(\.\d+)?\b/.test(s)) continue;
      if (/^\d+[.)]/.test(s)) continue; // numbered-list leader
      if (!CONTEXT_RE.test(s)) bare.push(s);
    }
    if (bare.length >= 3) {
      results.push(R(349, 'warn', `${shortPath(p.url)}: ${bare.length} sentence(s) carry bare numbers with no unit/currency/date/scope in the same sentence (e.g. "${bare[0].slice(0, 70)}"). "Grew 34%" is unciteable; "Revenue grew 34% year over year in FY2025" is.`, [{ url: p.url, note: bare.slice(0, 2).map((s) => s.slice(0, 50)).join(' | ') }], { bareNumberSentences: bare.length }));
    } else {
      results.push(R(349, 'pass', `${shortPath(p.url)}: numbers carry their unit/timeframe in-sentence (${bare.length} exceptions).`, [], { bareNumberSentences: bare.length }));
    }
  }
  return results;
};

checkers[350] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(350, 'needs_data', 'No content pages to check heading ids on.');
  const SLUG_RE = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
  const results = [];
  for (const p of pages) {
    const hs = (p.doc.headings || []).filter((h) => h.level === 2 || h.level === 3);
    if (!hs.length) continue;
    const noId = hs.filter((h) => !h.id);
    const uglyId = hs.filter((h) => h.id && !SLUG_RE.test(String(h.id)));
    if (noId.length || uglyId.length) {
      const bits = [];
      if (noId.length) bits.push(`${noId.length}/${hs.length} H2/H3 without an id`);
      if (uglyId.length) bits.push(`${uglyId.length} with non-slug ids (e.g. "${uglyId[0].id}")`);
      results.push(R(350, 'warn', `${shortPath(p.url)}: ${bits.join('; ')}. AI Overviews and AI Mode deep-link to fragments — every H2/H3 needs a stable slugified id that survives republish.`, [{ url: p.url, note: bits.join('; ') }], { headings: hs.length, missingIds: noId.length }));
    } else {
      results.push(R(350, 'pass', `${shortPath(p.url)}: all ${hs.length} H2/H3 headings carry slug-like ids.`, [], { headings: hs.length }));
    }
  }
  return results.length ? results : R(350, 'needs_data', 'No H2/H3 headings found on content pages.');
};

checkers[351] = async (ctx) => {
  let ids = 0; let headings = 0;
  for (const p of contentPages(ctx)) {
    for (const h of p.doc.headings || []) {
      if (h.level === 2 || h.level === 3) { headings += 1; if (h.id) ids += 1; }
    }
  }
  return R(351, 'pass',
    `Heading permanence cannot be verified from a single crawl — treat heading text as semi-permanent: changing the wording resets whatever passage history exists (fragment deep-links from AI Overviews/AI Mode break too). Editorial rule: revise section bodies freely, revise heading text only when the meaning changes. Observed: ${headings} H2/H3 headings on content pages, ${ids} with fragment ids that deep-links may already target.`,
    [], { h2h3Count: headings, withIds: ids });
};

// ---------------------------------------------------------------------------
// 352–365 AEO — Google surface mechanics
// ---------------------------------------------------------------------------

checkers[352] = async (ctx) => R(352, 'needs_data',
  'Requires GSC + Semrush/Ahrefs snippet tracking. Re-baseline featured-snippet effort before allocating budget: third-party tracking shows snippets down over 90% on desktop and mobile between April 2025 and July 2026, and Glenn Gabe\'s per-site GSC analyses showed 35–57% drops as early as March 2025. Measure YOUR footprint (Semrush → Positions → SERP features, or Ahrefs); if it is down over 50% YoY, demote snippet work to P2 and move the effort to passage/chunk hygiene (checks 339–351).');

checkers[353] = async (ctx) => R(353, 'needs_data',
  'Requires SERP-feature data for your tracked keywords. Where snippets still fire, format limits are: paragraph snippets truncate at ~40–60 words / ~300 characters; list snippets show ~8 items; table snippets show ~3 columns × ~9 rows. Shape the candidate block on-page to fit inside those envelopes so the truncation point falls after the complete answer.');

checkers[354] = async (ctx) => {
  const pages = priorityPages(ctx);
  if (!pages.length) return R(354, 'needs_data', 'No priority pages found to count question-form headings on (target 5–12 distinct sub-intent questions per priority page).');
  const results = [];
  for (const p of pages) {
    const qs = uniq((p.doc.headings || [])
      .filter((h) => (h.level === 2 || h.level === 3) && QUESTION_HEAD_RE.test(collapseWs(h.text)))
      .map((h) => collapseWs(h.text).toLowerCase()));
    const n = qs.length;
    const metrics = { questionHeadings: n };
    if (n >= 5 && n <= 12) {
      results.push(R(354, 'pass', `${shortPath(p.url)}: ${n} distinct question-form headings — inside the 5–12 band that maps AI Mode query fan-out (one question decomposed into many sub-queries fired independently).`, [], metrics));
    } else if (n < 5) {
      results.push(R(354, 'warn', `${shortPath(p.url)}: only ${n} question-form heading(s) (target 5–12 mapped to distinct sub-intents, not paraphrases). AI Mode fan-out can cite a page for a sub-query it doesn't rank for — each owned sub-intent needs its own heading.`, [{ url: p.url, note: `${n} question headings` }], metrics));
    } else {
      results.push(R(354, 'warn', `${shortPath(p.url)}: ${n} question-form headings — above the 5–12 band; check they are distinct sub-intents rather than paraphrases of the head term (paraphrase padding dilutes each passage).`, [{ url: p.url, note: `${n} question headings` }], metrics));
    }
  }
  return results;
};

checkers[355] = async (ctx) => {
  const all = new Set();
  for (const p of priorityPages(ctx)) {
    for (const h of p.doc.headings || []) {
      const t = collapseWs(h.text);
      if ((h.level === 2 || h.level === 3) && QUESTION_HEAD_RE.test(t)) all.add(t.toLowerCase());
    }
  }
  const method = 'Build the fan-out map BEFORE writing: minimum 10 sub-queries per pillar, each with an owning heading. Sources: Ahrefs Matching/Related terms + Search Suggestions, Semrush Keyword Magic → Questions, plus running the query in AI Mode and harvesting the follow-up chips.';
  if (all.size >= 10) {
    return R(355, 'pass', `${all.size} distinct question-form headings across priority pages — a de-facto fan-out map exists on-page. Maintain it deliberately: ${method}`, [], { distinctQuestions: all.size });
  }
  return R(355, 'warn', `Only ${all.size} distinct question-form headings across all priority pages — no evidence of a fan-out map (minimum 10 sub-queries per pillar, each with an owning heading). ${method}`, [], { distinctQuestions: all.size });
};

checkers[356] = async (ctx) => R(356, 'needs_data',
  'Requires live SERP data: pull the People-Also-Ask strings for your target queries (Ahrefs/Semrush or manual SERP capture). PAA capture format: the heading text equals the PAA string VERBATIM, a 30–50-word answer sits directly beneath, detail follows after. On-site precondition already measurable: question-form headings audit is check 354.');

checkers[357] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(357, 'needs_data', 'No content pages to test the direct-answer pattern on.');
  const results = [];
  for (const p of pages) {
    const bad = [];
    for (const ha of p.doc.headingAnswers || []) {
      const first = sentencesOf(ha.firstWords)[0] || collapseWs(ha.firstWords);
      if (!first) continue;
      if (HEDGE_OPEN_RE.test(first) || /^(maybe|perhaps|possibly)\b/i.test(first)) {
        bad.push(`"${collapseWs(ha.heading).slice(0, 40)}" → "${first.slice(0, 60)}"`);
      }
    }
    if (bad.length) {
      results.push(R(357, 'warn', `${shortPath(p.url)}: ${bad.length} section(s) violate the direct-answer pattern (sentence 1 = the answer, declarative, entity-named, no hedge; sentence 2 = qualifier; sentence 3 = number/source). Found hedge openers: ${bad[0]}`, [{ url: p.url, note: bad.slice(0, 2).join(' | ') }]));
    } else if ((p.doc.headingAnswers || []).length) {
      results.push(R(357, 'pass', `${shortPath(p.url)}: no "it depends"/"in this article" hedge openers under any heading.`));
    }
  }
  return results.length ? results : R(357, 'needs_data', 'No heading/answer sections found.');
};

checkers[358] = async (ctx) => {
  let faqPages = 0;
  const affected = [];
  for (const p of htmlPages(ctx)) {
    if (jsonLdNodes(p.doc).some((n) => hasType(n, /FAQPage/))) {
      faqPages += 1;
      if (affected.length < AFFECTED_CAP) affected.push({ url: p.url, note: 'FAQPage markup present' });
    }
  }
  if (faqPages > 0) {
    return R(358, 'pass',
      `FAQPage schema found on ${faqPages} page(s). Set expectations correctly: Google FAQ rich results stopped May 7 2026, the search-appearance report and Rich Results Test support dropped June 2026, API support ended August 2026 — remove any FAQ rich-result KPIs. Do NOT rip out the markup (zero cost to keep), and keep the visible Q&A content — the visible text is what feeds passage retrieval now.`,
      affected, { faqPagePages: faqPages });
  }
  return R(358, 'pass',
    'No FAQPage schema on the site — that is fine. Do not add it expecting Google rich results (they ended May 7 2026; tooling support removed June–August 2026). If FAQ content exists or gets written, the value lives in visible, heading-based Q&A text (check 359), with or without markup.',
    [], { faqPagePages: 0 });
};

checkers[359] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(359, 'needs_data', 'No content pages to scan for accordion-hidden FAQ content.');
  const doms = await sampleDoms(pages, 8);
  if (!doms.length) return R(359, 'needs_data', 'Raw HTML unavailable to detect <details>/accordion FAQ containers.');
  const results = [];
  for (const { page, $ } of doms) {
    let detailsQa = 0; let accordionQa = 0;
    $('details').each((i, el) => {
      const sum = collapseWs($(el).find('summary').first().text());
      if (QUESTION_HEAD_RE.test(sum) && wordsOf($(el).text()).length > wordsOf(sum).length + 5) detailsQa += 1;
    });
    $('[class*="accordion"], [class*="faq-item"], [class*="collapse"]').each((i, el) => {
      if (accordionQa >= 40) return;
      const t = collapseWs($(el).text());
      if (/\?/.test(t) && wordsOf(t).length > 12) accordionQa += 1;
    });
    if (detailsQa + accordionQa > 0) {
      results.push(R(359, 'warn', `${shortPath(page.url)}: FAQ content lives in ${detailsQa} <details> block(s) and ~${accordionQa} accordion-class container(s) instead of visible heading-based Q&A. The value migrated from the rich result to the chunk: convert to real <h3> question headings with visible answer text in raw HTML (client-hydrated accordions are invisible to non-rendering AI crawlers).`, [{ url: page.url, note: `${detailsQa} details, ${accordionQa} accordion blocks` }], { detailsQa, accordionQa }));
    } else {
      results.push(R(359, 'pass', `${shortPath(page.url)}: no accordion-hidden Q&A detected — question content (if any) is visible in raw HTML.`));
    }
  }
  return results;
};

checkers[360] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(360, 'needs_data', 'No content pages to scan for definition blocks.');
  const DEF_RE = /\b[A-Z][A-Za-z0-9 -]{1,40} (is|are) (an?|the) [a-z][^.!?]{5,120}\b(that|which|used|for)\b/;
  let defs = 0;
  const where = [];
  for (const p of pages) {
    const hits = (sentencesOf(p.doc.text).slice(0, 200)).filter((s) => DEF_RE.test(s) && wordsOf(s).length <= 35);
    if (hits.length) { defs += hits.length; if (where.length < AFFECTED_CAP) where.push({ url: p.url, note: hits[0].slice(0, 70) }); }
  }
  return R(360, 'pass',
    `Informational: ${defs} definition-pattern sentence(s) found across ${pages.length} content pages ("X is a [category] that [function]…", ≤35 words, term as grammatical subject). ${defs === 0 ? 'None found — for definitional queries, add one per key concept: models quote these verbatim.' : 'Keep the term as the grammatical subject and the block under 35 words.'}`,
    where, { definitionBlocks: defs });
};

checkers[361] = async (ctx) => {
  const pages = htmlPages(ctx).filter((p) => (p.doc.tables || []).length > 0);
  if (!pages.length) return R(361, 'not_applicable', 'No tables found — comparison-table rules do not bind.');
  const doms = await sampleDoms(pages, 8);
  if (!doms.length) return R(361, 'needs_data', 'Raw HTML unavailable to inspect table cell structure (colspan/star images).');
  const results = [];
  for (const { page, $ } of doms) {
    const issues = [];
    const merged = $('table [colspan], table [rowspan]').filter((i, el) => {
      const c = parseInt($(el).attr('colspan') || '1', 10);
      const r = parseInt($(el).attr('rowspan') || '1', 10);
      return c > 1 || r > 1;
    }).length;
    if (merged > 0) issues.push(`${merged} merged cell(s) (colspan/rowspan > 1) — merged cells break row-wise parsing`);
    const starImgs = $('table img').filter((i, el) => /star|rating/i.test(String($(el).attr('src') || '') + ' ' + String($(el).attr('alt') || '')) || !collapseWs($(el).attr('alt') || '')).length;
    if (starImgs > 0) issues.push(`${starImgs} image(s) inside tables (ratings encoded only as star images have no text equivalent)`);
    $('table').each((i, el) => {
      const firstHead = collapseWs($(el).find('tr').first().find('th,td').first().text());
      if (firstHead && /^[\d.,%$]+$/.test(firstHead)) issues.push(`first column header is numeric ("${firstHead}") — entity names belong in column 1`);
    });
    if (issues.length) {
      results.push(R(361, 'warn', `${shortPath(page.url)}: ${issues.slice(0, 3).join('; ')}. Comparison tables need entity names in the first column, one attribute per column, no merged cells, and text equivalents for ✓/✗/stars.`, [{ url: page.url, note: issues[0] }]));
    } else {
      results.push(R(361, 'pass', `${shortPath(page.url)}: tables are flat (no merged cells, no rating images, entity-first columns).`));
    }
  }
  return results;
};

// 362, 363 intentionally not implemented (verdict-line and voice-answer style
// judgments need editorial review); registry default applies.

checkers[364] = async (ctx) => {
  const HOWTO_RE = /how[-\s]?to|step[-\s]?by[-\s]?step|\bguide\b|\bsteps\b|\btutorial\b/i;
  const pages = htmlPages(ctx).filter((p) => {
    const t = (p.doc.title && p.doc.title.text) || '';
    const h1 = (p.doc.h1 && p.doc.h1[0] && p.doc.h1[0].text) || '';
    return HOWTO_RE.test(t) || HOWTO_RE.test(h1) || HOWTO_RE.test(pathOf(p.url));
  });
  if (!pages.length) return R(364, 'not_applicable', 'No how-to/guide pages detected (by title/H1/URL) — numbered-step rule does not bind.');
  const doms = await sampleDoms(pages, 6);
  if (!doms.length) return R(364, 'needs_data', 'Raw HTML unavailable to verify <ol> step lists on how-to pages.');
  const results = [];
  const IMPERATIVE_RE = /^(check|open|click|choose|select|set|add|remove|install|call|book|measure|mix|apply|turn|press|enter|go|start|stop|clean|prepare|cut|place|verify|confirm|schedule|contact|fill|submit|download|upload)\b/i;
  for (const { page, $ } of doms) {
    const ols = $('ol');
    if (!ols.length) {
      results.push(R(364, 'warn', `${shortPath(page.url)}: how-to page with no <ol> numbered steps. HowTo rich results died in 2023, but visible numbered steps with imperative-verb openers still match the "process → numbered list" answer shape engines extract.`, [{ url: page.url, note: 'no <ol> on a how-to page' }]));
      continue;
    }
    let imperative = 0; let total = 0;
    ols.first().find('> li').each((i, el) => {
      total += 1;
      if (IMPERATIVE_RE.test(collapseWs($(el).text()))) imperative += 1;
    });
    results.push(R(364, 'pass', `${shortPath(page.url)}: ${ols.length} ordered list(s); ${imperative}/${total} first-list steps open with an imperative verb. Informational — keep steps visible and imperative.`, [], { orderedLists: ols.length, imperativeSteps: imperative, steps: total }));
  }
  return results;
};

checkers[365] = async (ctx) => {
  let typed = 0;
  for (const p of htmlPages(ctx)) typed += jsonLdNodes(p.doc).length;
  return R(365, 'pass',
    `Schema positioning check (informational): ${typed} typed JSON-LD node(s) found across crawled pages. Implement structured data for the surfaces that still render it — Microsoft's Fabrice Canel confirmed (SMX Munich, March 2025) that schema helps Bing's LLMs — but do NOT budget it as an AI ranking lever: a Search Atlas analysis found no correlation between schema coverage and LLM citation rates across OpenAI/Gemini/Perplexity. Ship it, validate it (engineer-4 schema checks cover validity), and keep it out of AI-citation KPIs.`,
    [], { jsonLdNodes: typed });
};

// ---------------------------------------------------------------------------
// 366–385 GEO — what actually gets a passage cited
// ---------------------------------------------------------------------------

checkers[366] = async (ctx) => R(366, 'needs_data',
  'Requires rank tracking around any GEO rewrite. Retrieval eligibility beats phrasing: SAGEO Arena found body-only "GEO rewrites" CUT top-20 presence by 9% and final citations by 6%. Protocol: record the head-term organic position before the rewrite; any rewrite must hold or improve it; roll back on a 3-position median loss across tracked terms. Pair with check 423 (body-only optimization is net-negative as a standalone project).');

checkers[367] = async (ctx) => {
  const pages = priorityPages(ctx);
  if (!pages.length) return R(367, 'needs_data', 'No priority pages found. Requirement: ≥1 original attributable statistic per priority page — a number that exists nowhere else on the web, from your own data, with sample size and date (e.g. "n = 1,842 responses, collected March 2026").');
  const STAT_RE = /(\bn\s*=\s*\d|we (surveyed|analy[sz]ed|measured|tested|reviewed|tracked)\b[^.!?]*\d|\bour (data|survey|study|analysis|customers?)\b[^.!?]*\d|based on \d[\d,]* (jobs|projects|customers|responses|cases|installations|repairs))/i;
  const results = [];
  for (const p of pages) {
    const m = String(p.doc.text || '').match(STAT_RE);
    if (m) {
      results.push(R(367, 'pass', `${shortPath(p.url)}: original-statistic signal found ("${collapseWs(m[0]).slice(0, 60)}…").`));
    } else {
      results.push(R(367, 'warn', `${shortPath(p.url)}: no original attributable statistic detected (patterns like "n = …", "we surveyed/analyzed … <number>"). Every priority page needs ≥1 number that exists nowhere else on the web, with sample size and date — competitors can copy prose, not your dataset.`, [{ url: p.url, note: 'no original-stat pattern' }]));
    }
  }
  return results;
};

checkers[368] = async (ctx) => {
  let good = 0; let near = 0;
  for (const p of priorityPages(ctx)) {
    for (const ha of p.doc.headingAnswers || []) {
      if (/\d/.test(ha.firstWords || '')) near += 1;
    }
    if (/\bn\s*=\s*\d/.test(p.doc.text || '')) good += 1;
  }
  return R(368, 'needs_data',
    `Requires editorial review of each statistic. Format spec: number + unit + subject + timeframe + method, in ONE sentence, ≤30 words, adjacent to a heading. Observed on-site: ${near} heading-adjacent answer block(s) already contain a number; ${good} page(s) show an "n = …" pattern. Rewrite any stat that spreads its unit/date/method across multiple sentences — split stats don't survive chunking.`,
    [], { headingAdjacentNumbers: near, nEqualsPages: good });
};

checkers[369] = async (ctx) => {
  const research = htmlPages(ctx).filter((p) => /research|study|survey|report|benchmark|data|statistics/i.test(pathOf(p.url) + ' ' + ((p.doc.title && p.doc.title.text) || '')));
  return R(369, 'needs_data',
    `Requires content-calendar review: one original-research asset per topic cluster per year, with a PERMANENT methodology section and a machine-readable data table. Observed on-site: ${research.length} research-looking URL(s) ${research.length ? '(' + research.slice(0, 3).map((p) => shortPath(p.url)).join(', ') + ')' : ''}. Rationale: competitors can copy your prose, not your dataset — original data is the only durable GEO moat (the ~41% quotation gain from the 2023 Princeton GEO paper held only inside a fixed retrieval context; data assets survive because they earn the retrieval).`,
    research.slice(0, 10).map((p) => ({ url: p.url, note: 'research-like asset' })), { researchLikePages: research.length });
};

checkers[370] = async (ctx) => {
  const longs = htmlPages(ctx).filter((p) => (p.doc.wordCount || 0) >= 1000);
  if (!longs.length) return R(370, 'not_applicable', 'No long-form assets (≥1000 words) to count attributed quotes on.');
  const QUOTE_RE = /["“][^"”]{20,300}["”][,.]?\s*(said|says|according to|explains|notes)\s+[A-Z]/g;
  const results = [];
  for (const p of longs) {
    const n = (String(p.doc.text || '').match(QUOTE_RE) || []).length;
    if (n >= 2) {
      results.push(R(370, 'pass', `${shortPath(p.url)}: ${n} attributed quotation(s) ("…," said Name, Title at Org).`, [], { quotes: n }));
    } else {
      results.push(R(370, 'warn', `${shortPath(p.url)}: ${n} attributed quotation(s) — target ≥2 named-source quotes per long-form asset in the form "<quote>," said <Name>, <Title> at <Org>. Quotations were the strongest single GEO lever in the Princeton/Georgia Tech data (~41% relative gain, within a fixed context).`, [{ url: p.url, note: `${n} attributed quotes` }], { quotes: n }));
    }
  }
  return results;
};

checkers[371] = async (ctx) => {
  const pages = priorityPages(ctx);
  if (!pages.length) return R(371, 'needs_data', 'No priority pages to count named entities on (target ≥10 distinct real entities per priority page — products, companies, standards, people, places, regulations).');
  const results = [];
  for (const p of pages) {
    const ents = namedEntitiesOf(p.doc.text);
    const n = ents.size;
    if (n >= 10) {
      results.push(R(371, 'pass', `${shortPath(p.url)}: ${n} distinct named entities detected (e.g. ${[...ents].slice(0, 5).join(', ')}).`, [], { entities: n }));
    } else {
      results.push(R(371, 'warn', `${shortPath(p.url)}: only ${n} distinct named entities detected — target ≥10 with correct canonical spellings (products, companies, standards, people, places, regulations). Models retrieve on entities; entity-sparse pages have weak embedding anchors.`, [{ url: p.url, note: `${n} entities` }], { entities: n }));
    }
  }
  return results;
};

checkers[372] = async (ctx) => {
  const longs = htmlPages(ctx).filter((p) => (p.doc.wordCount || 0) >= 1000);
  const dead = (crawlOf(ctx).externalSample || []).filter((e) => e && (e.status === 0 || e.status >= 400));
  const thin = [];
  for (const p of longs) {
    const ext = uniq(((p.doc.links || []).filter((l) => l && l.internal === false && l.href)).map((l) => { try { return new URL(l.href).hostname; } catch { return null; } }).filter(Boolean));
    if (ext.length < 3) thin.push({ url: p.url, note: `${ext.length} outbound domain(s)` });
  }
  const metrics = { longAssets: longs.length, deadOutbound: dead.length, assetsUnder3Outbound: thin.length };
  if (dead.length) {
    return R(372, 'fail', `${dead.length} sampled outbound link(s) are dead (non-200): dead references actively hurt trust and citability — link-check monthly. ${thin.length ? thin.length + ' long asset(s) also carry fewer than 3 outbound authority links.' : ''}`, dead.slice(0, AFFECTED_CAP).map((e) => ({ url: e.url, note: `HTTP ${e.status}` })), metrics);
  }
  if (thin.length) {
    return R(372, 'warn', `${thin.length}/${longs.length} long asset(s) carry fewer than 3 outbound links to authoritative domains (observed counts per page listed). Outbound corroboration to non-competing authorities is a citability signal; zero dead ones allowed.`, thin, metrics);
  }
  if (!longs.length) return R(372, 'not_applicable', 'No long-form assets (≥1000 words) found.');
  return R(372, 'pass', `All ${longs.length} long assets carry ≥3 outbound authority links; ${(crawlOf(ctx).externalSample || []).length} sampled external links all resolve (no dead outbound).`, [], metrics);
};

checkers[373] = async (ctx) => {
  const pages = priorityPages(ctx);
  if (!pages.length) return R(373, 'needs_data', 'No priority pages found for freshness measurement.');
  const lastmods = sitemapLastmodMap(ctx);
  const norm = normOf(ctx);
  const known = [];
  let unknown = 0;
  for (const p of pages) {
    const dJson = jsonLdModified(p.doc);
    const dSm = lastmods.get(norm(p.url)) || null;
    const best = [dJson, dSm].filter(Boolean).sort((a, b) => b - a)[0] || null;
    if (!best) { unknown += 1; continue; }
    known.push({ page: p, date: best, days: daysAgo(best) });
  }
  const seer = 'Seer Interactive (7,683 dated pages, 47,097 citations, Mar–Jun 2026): 75% of AI-cited pages were updated within the last year, 88% within two (Gemini 78%/90%, ChatGPT 73%/87%, Perplexity 65%/83%); only 42% were fresh by original publish date vs 72% by last update. Target: ≥90% of priority URLs updated within 365 days.';
  if (!known.length) {
    return R(373, 'needs_data', `No dateModified (JSON-LD) or sitemap <lastmod> found on any priority page — freshness is unmeasurable AND invisible to engines. Add both, then update substantively. ${seer}`);
  }
  const stale = known.filter((k) => k.days > 365);
  const freshShare = (known.length - stale.length) / known.length;
  const metrics = { priorityPages: pages.length, datedPages: known.length, undated: unknown, stalePages: stale.length, freshShare: Math.round(freshShare * 100) / 100 };
  if (freshShare < 0.9) {
    return R(373, 'fail', `Only ${Math.round(freshShare * 100)}% of dated priority pages were updated within 365 days (${stale.length}/${known.length} stale${unknown ? ', ' + unknown + ' undated' : ''}). ${seer}`, stale.slice(0, AFFECTED_CAP).map((k) => ({ url: k.page.url, note: `last update ${k.date.toISOString().slice(0, 10)} (${k.days} days ago)` })), metrics);
  }
  return R(373, 'pass', `${Math.round(freshShare * 100)}% of dated priority pages updated within 365 days (${known.length} dated, ${unknown} undated). ${seer}`, [], metrics);
};

checkers[374] = async (ctx) => {
  const lastmods = sitemapLastmodMap(ctx);
  return R(374, 'needs_data',
    `Requires CMS/git revision history: each refresh must change ≥15% of body tokens or add/replace a data point, with the diff logged — date-only bumps are the pattern engines discount (and check 376 covers backdating). On-site signal: ${lastmods.size} sitemap URL(s) carry <lastmod>; this auditor stores per-page content hashes, so a re-audit after your next update cycle can verify that dates moved WITH content changes.`,
    [], { lastmodUrls: lastmods.size });
};

checkers[375] = async (ctx) => {
  const pages = priorityPages(ctx);
  if (!pages.length) return R(375, 'needs_data', 'No priority pages to compare date sources on (visible date, JSON-LD datePublished/dateModified, sitemap <lastmod> must agree within 24h).');
  const lastmods = sitemapLastmodMap(ctx);
  const norm = normOf(ctx);
  const disagree = [];
  let compared = 0;
  const VISIBLE_DATE_RE = /\b(updated|last (updated|modified|reviewed)|published)[^.\n]{0,30}?((\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})|((jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})|(\d{4}-\d{2}-\d{2}))/i;
  let visibleDates = 0;
  for (const p of pages) {
    if (VISIBLE_DATE_RE.test(p.doc.text || '')) visibleDates += 1;
    const dJson = jsonLdModified(p.doc);
    const dSm = lastmods.get(norm(p.url)) || null;
    if (dJson && dSm) {
      compared += 1;
      const diffDays = Math.abs(dJson - dSm) / 86400000;
      if (diffDays > 1.5) disagree.push({ url: p.url, note: `JSON-LD ${dJson.toISOString().slice(0, 10)} vs sitemap lastmod ${dSm.toISOString().slice(0, 10)} (${Math.round(diffDays)}d apart)` });
    }
  }
  const metrics = { pagesCompared: compared, disagreements: disagree.length, pagesWithVisibleDate: visibleDates };
  if (disagree.length) {
    return R(375, 'warn', `${disagree.length}/${compared} priority page(s) show JSON-LD dateModified and sitemap <lastmod> more than a day apart — the three date surfaces (visible on-page, JSON-LD, sitemap) must agree within 24 hours or engines distrust all of them. ${visibleDates}/${pages.length} pages carry a detectable visible date.`, disagree, metrics);
  }
  if (!compared) return R(375, 'needs_data', `Could not compare: JSON-LD dates and sitemap lastmod never co-occur on priority pages (${visibleDates}/${pages.length} pages show a visible date). Publish all three date surfaces and keep them within 24h of each other.`, [], metrics);
  return R(375, 'pass', `JSON-LD dateModified and sitemap <lastmod> agree (≤24h apart) on all ${compared} comparable priority pages; ${visibleDates}/${pages.length} also show a visible on-page date.`, [], metrics);
};

checkers[376] = async (ctx) => R(376, 'needs_data',
  'Requires git/CMS revision history: automate a comparison of each page\'s published dateModified against the real last content revision. Rule: NEVER backdate — a dateModified ahead of the real change is the freshness-spam pattern engines are trained on (see 373: freshness credit comes from last-UPDATE date, so faking it is tempting and detectable). This auditor\'s stored content hashes across audits can serve as the ground-truth revision log going forward.');

checkers[377] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(377, 'needs_data', 'No content pages to measure filler share on.');
  const results = [];
  for (const p of pages) {
    const paras = (p.doc.paragraphs || []).filter((t) => wordsOf(t).length >= 15);
    if (!paras.length) continue;
    const filler = paras.filter((t) => !properNounIn(' ' + t) && !/\d/.test(t) && !ACTION_VERB_RE.test(t));
    const share = filler.length / paras.length;
    const metrics = { paragraphs: paras.length, fillerParagraphs: filler.length, fillerShare: Math.round(share * 100) / 100 };
    if (share > 0.2) {
      results.push(R(377, 'warn', `${shortPath(p.url)}: ${filler.length}/${paras.length} paragraphs (${Math.round(share * 100)}%) contain no proper noun, no number and no action verb — filler that lowers information-per-token and depresses embedding match (threshold 20%). Delete or densify (e.g. "${filler[0].slice(0, 60)}…").`, [{ url: p.url, note: `${Math.round(share * 100)}% filler paragraphs` }], metrics));
    } else {
      results.push(R(377, 'pass', `${shortPath(p.url)}: filler-paragraph share ${Math.round(share * 100)}% (≤20%).`, [], metrics));
    }
  }
  return results.length ? results : R(377, 'needs_data', 'No paragraphs of measurable length found.');
};

checkers[378] = async (ctx) => {
  const HEDGES = /\b(may|might|could|perhaps|possibly|arguably|somewhat|generally|often|usually|likely|probably|it depends|in some cases|tends? to)\b/gi;
  const pages = contentPages(ctx);
  if (!pages.length) return R(378, 'needs_data', 'No content pages to measure hedge density on.');
  let words = 0; let hedges = 0;
  const rows = [];
  for (const p of pages) {
    const w = p.doc.wordCount || 0;
    const h = (String(p.doc.text || '').match(HEDGES) || []).length;
    words += w; hedges += h;
    if (rows.length < 20 && w > 0) rows.push({ url: p.url, note: `${(h / w * 1000).toFixed(1)} hedges/1000 words` });
  }
  const density = words ? hedges / words * 1000 : 0;
  const metrics = { hedgeWords: hedges, per1000Words: Math.round(density * 10) / 10 };
  const caveat = 'Caveat from the 2026 survey: generic "confidence-boosting tone" showed unstable effects — remove hedges where FACTS exist; never assert what you cannot support.';
  if (density > 20) {
    return R(378, 'warn', `Hedge density ${metrics.per1000Words}/1000 words across content pages (informational; >20 is heavy). Replace hedged claims that have supporting facts with the fact itself. ${caveat}`, rows, metrics);
  }
  return R(378, 'pass', `Hedge density ${metrics.per1000Words}/1000 words (informational). ${caveat}`, rows, metrics);
};

checkers[379] = async (ctx) => {
  const assets = htmlPages(ctx).filter((p) => /\/(blog|news|articles?|insights|resources|guides?)\//i.test(pathOf(p.url) + '/') || jsonLdNodes(p.doc).some((n) => hasType(n, /Article|BlogPosting|NewsArticle/)));
  if (!assets.length) return R(379, 'not_applicable', 'No article/blog assets detected — authorship rule does not bind on service/location pages.');
  const results = [];
  for (const p of assets) {
    const nodes = jsonLdNodes(p.doc);
    const persons = nodes.filter((n) => hasType(n, /^Person$/));
    const authors = [];
    for (const n of nodes) {
      const a = n.author;
      for (const x of Array.isArray(a) ? a : a ? [a] : []) {
        const name = typeof x === 'string' ? x : (x && x.name) || '';
        if (name) authors.push({ name: collapseWs(String(name)), sameAs: x && typeof x === 'object' ? x.sameAs : null });
      }
    }
    const generic = authors.filter((a) => /^(admin|editor|editorial team|staff|team|webmaster)$/i.test(a.name));
    const issues = [];
    if (!authors.length) issues.push('no author in structured data');
    if (generic.length) issues.push(`generic byline "${generic[0].name}" (zero "Admin"/"Editorial Team" bylines allowed on expertise content)`);
    const hasSameAs = authors.some((a) => a.sameAs && (Array.isArray(a.sameAs) ? a.sameAs.length : true)) || persons.some((n) => n.sameAs);
    if (authors.length && !persons.length) issues.push('author is not a Person schema node');
    if (authors.length && !hasSameAs) issues.push('no sameAs on the author (link LinkedIn/ORCID/personal site)');
    if (issues.length) {
      results.push(R(379, 'warn', `${shortPath(p.url)}: ${issues.join('; ')}. Every asset needs a named author with bio, credentials, Person schema and sameAs, plus an author archive page.`, [{ url: p.url, note: issues.join('; ') }]));
    } else {
      results.push(R(379, 'pass', `${shortPath(p.url)}: named author "${authors[0].name}" with Person schema${hasSameAs ? ' + sameAs' : ''}.`));
    }
  }
  return results;
};

checkers[380] = async (ctx) => {
  const research = htmlPages(ctx).filter((p) => /research|study|survey|report|benchmark|statistics|data/i.test(pathOf(p.url) + ' ' + ((p.doc.title && p.doc.title.text) || '')));
  if (!research.length) return R(380, 'not_applicable', 'No research-style pages detected — methodology-block rule does not bind (see 369 for building such assets).');
  const results = [];
  for (const p of research) {
    const t = String(p.doc.text || '');
    const hasMeth = /methodolog/i.test(t);
    const hasReviewed = /last reviewed( by)?|reviewed by/i.test(t);
    if (hasMeth && hasReviewed) {
      results.push(R(380, 'pass', `${shortPath(p.url)}: methodology and last-reviewed blocks present.`));
    } else {
      const missing = [!hasMeth && '"Methodology" block', !hasReviewed && '"Last reviewed by" block'].filter(Boolean).join(' and ');
      results.push(R(380, 'warn', `${shortPath(p.url)}: research-style page missing ${missing} (required on 100% of original-research pages — they are what third parties and models verify against).`, [{ url: p.url, note: `missing ${missing}` }]));
    }
  }
  return results;
};

checkers[381] = async (ctx) => {
  let tables = 0; let ols = 0;
  for (const p of priorityPages(ctx)) tables += (p.doc.tables || []).length;
  return R(381, 'needs_data',
    `Requires running the target prompts in ChatGPT, Perplexity and AI Mode and noting the response SHAPE, then matching it on-page: comparison → table; process → numbered list; definition → paragraph; ranking → ordered list with a one-line rationale per item. On-site inventory available to match against: ${tables} table(s) on priority pages (checks 361/345 audit their quality). A page whose format mismatches the engine's preferred answer shape rarely gets quoted even when retrieved.`,
    [], { priorityPageTables: tables, orderedListsSampled: ols });
};

checkers[382] = async (ctx) => {
  const CONSTRAINT_RE = /\b(when not to|limitations?|drawbacks?|downsides?|disadvantages?|cons\b|vs\.?\b|versus|alternatives?|is .{2,40} worth it|pricing objections?|edge cases?)\b/i;
  let hits = 0;
  const where = [];
  for (const p of contentPages(ctx)) {
    for (const h of p.doc.headings || []) {
      if (CONSTRAINT_RE.test(h.text || '')) {
        hits += 1;
        if (where.length < 20) where.push({ url: p.url, note: collapseWs(h.text).slice(0, 60) });
      }
    }
  }
  return R(382, 'needs_data',
    `Requires a pillar-by-pillar editorial map: ≥2 sections per pillar covering the constraint sub-intents competitors skip — "when not to use X", "X limitations", "X vs [alt] for [edge case]", pricing objections. These are the fan-out sub-queries with the least competition. On-site signal: ${hits} constraint-style heading(s) found across content pages${hits ? ' (see affected)' : ' — none yet'}.`,
    where, { constraintHeadings: hits });
};

checkers[383] = async (ctx) => {
  const COMMERCIAL_RE = /pricing|price|plans?|cost|rates?|packages?|fees?/i;
  const pages = htmlPages(ctx).filter((p) => COMMERCIAL_RE.test(pathOf(p.url)) || COMMERCIAL_RE.test((p.doc.title && p.doc.title.text) || ''));
  if (!pages.length) return R(383, 'not_applicable', 'No commercial/pricing pages detected by URL or title.');
  const PRICE_RE = /([$€£₹]|\bBD\b|\bBHD\b|\bUSD\b|\bAED\b|\bSAR\b|\bEUR\b|\bGBP\b)\s?\d|(\b\d[\d,]*(\.\d+)?\s?(BD|BHD|USD|AED|SAR|dinars?|dollars?|euros?|pounds?))|(from \d+)|(\d+\s?\/\s?(mo|month|yr|year|hour|visit|session))/i;
  const CONTACT_ONLY_RE = /\b(contact|call|email)\s+(us\s+)?(for|to get)\s+(a\s+)?(pricing|price|quote|estimate)\b|\bpricing (available )?(up)?on request\b/i;
  const results = [];
  for (const p of pages) {
    const t = String(p.doc.text || '');
    const hasPrice = PRICE_RE.test(t);
    const contactOnly = CONTACT_ONLY_RE.test(t);
    if (hasPrice) {
      results.push(R(383, 'pass', `${shortPath(p.url)}: numeric price/range visible in raw text.`));
    } else if (contactOnly) {
      results.push(R(383, 'fail', `${shortPath(p.url)}: commercial page offers only "contact us for pricing" with NO numeric price in raw HTML — unciteable in any AI price-comparison answer; competitors with a visible range take the citation. Publish at least a starting price or range.`, [{ url: p.url, note: 'contact-only pricing' }]));
    } else {
      results.push(R(383, 'warn', `${shortPath(p.url)}: no numeric price or range detected in raw text on a commercial page (and no explicit contact-for-pricing either). Add a visible price or "from X" range.`, [{ url: p.url, note: 'no visible price' }]));
    }
  }
  return results;
};

// 384, 385 intentionally not implemented (controlled-vocabulary sheet and
// canonical-claim mapping are editorial governance); registry default applies.

// ---------------------------------------------------------------------------
// 386–395 Off-domain — where citations actually come from
// ---------------------------------------------------------------------------

const CITATION_AUDIT_PROTOCOL =
  'Citation-audit protocol: take your top 30 prompts; run each in ChatGPT, Perplexity, Google AI Mode, Copilot and Claude; log EVERY cited domain per run; rank domains by frequency; build the channel plan from that ranked list. Context: ~70–75% of citations come from sources you don\'t own (Semrush 230k-prompt/100M-citation study; Cleanlist Q1 2026 B2B: vendor-owned domains 28.4% ChatGPT / 22.7% Perplexity, review aggregators 14.2%/11.5%, Reddit 16.8%/24.3%).';

checkers[386] = async (ctx) => R(386, 'needs_data',
  `${CITATION_AUDIT_PROTOCOL} Do NOT start from a generic "Reddit + YouTube" assumption — platform mix swings hard by engine (Wikipedia ~20% of ChatGPT responses vs ~2% of AI Mode; ChatGPT's Reddit rate swung ~60%→~10% within six weeks in 2025).`);

checkers[387] = async (ctx) => R(387, 'needs_data',
  'Requires the check-386 citation audit first. Reddit playbook: identify the 5–10 subreddits ACTUALLY cited for your prompts (not the biggest ones), participate with a real account, disclose affiliation per subreddit rules. Astroturfing gets detected and banned, and Google\'s spam systems explicitly target manufactured mention-building — genuine participation only.');

checkers[388] = async (ctx) => R(388, 'needs_data',
  'Quarterly review required: confirm your top cited third-party domains are still crawlable by your target engines. Reddit gates crawler access contractually; multiple large publishers threatened to block Google AI crawlers in July 2026. A partner silently blocking a crawler removes your mentions from that engine with no signal on your side — re-run the check-386 audit quarterly and diff the cited-domain list.');

checkers[389] = async (ctx) => {
  let ytEmbeds = 0;
  const where = [];
  for (const p of htmlPages(ctx)) {
    for (const f of p.doc.iframes || []) {
      if (/youtube\.com|youtu\.be|youtube-nocookie/i.test(String(f.src || ''))) {
        ytEmbeds += 1;
        if (where.length < 10) where.push({ url: p.url, note: 'YouTube embed' });
      }
    }
  }
  return R(389, 'needs_data',
    `Requires YouTube Studio review: manual (not auto-only) captions, chapters in the description, a 100-word text summary with entity names, and each video embedded on the matching on-domain page. On-site signal: ${ytEmbeds} YouTube embed(s) found across crawled pages${ytEmbeds ? '' : ' — no videos are currently paired with on-domain pages'}.`,
    where, { youtubeEmbeds: ytEmbeds });
};

checkers[390] = async (ctx) => R(390, 'needs_data',
  'Requires review-platform dashboards. Targets: claimed profile, ≥25 reviews, category-page presence, feature/pricing fields complete, and comparison pages against your top 3 named competitors. Landscape note: G2 announced acquisition of Capterra, Software Advice and GetApp from Gartner in January 2026 — the aggregator landscape is consolidating, so a G2 profile increasingly covers what were four surfaces.');

checkers[391] = async (ctx) => R(391, 'needs_data',
  'Requires Trustpilot / vertical review-platform dashboards: profile claimed and verified, rating ≥4.0, ≥5 new reviews/month, and EVERY negative answered — models quote the response text as well as the review text, so an unanswered negative is quotable evidence against you.');

checkers[392] = async (ctx) => R(392, 'needs_data',
  'Requires the check-386 prompt runs: for each of your top 10 commercial prompts, list the top 5 cited "best X" listicle URLs, then confirm inclusion or run a documented outreach attempt for each. KPI: inclusion rate ≥60%. Third-party listicles are the retrieval substrate for recommendation prompts — an engine composing "best X in Y" answers quotes the listicle, not your homepage.');

checkers[393] = async (ctx) => {
  let liLinks = 0;
  for (const p of htmlPages(ctx)) {
    for (const l of p.doc.links || []) {
      if (/linkedin\.com/i.test(String(l.href || ''))) { liLinks += 1; break; }
    }
  }
  return R(393, 'needs_data',
    `Requires LinkedIn admin review: complete company page, ≥2 substantive posts/week from NAMED executives, long-form articles not just status posts. Why: LinkedIn is the #1 cited domain in Google AI Mode per Semrush's 100M-citation study. On-site signal: LinkedIn linked from ${liLinks} crawled page(s)${liLinks ? '' : ' — add the company-page link to the footer/sameAs so the entity association is machine-readable'}.`,
    [], { pagesLinkingLinkedIn: liLinks });
};

checkers[394] = async (ctx) => R(394, 'needs_data',
  'Requires PR planning data: aim digital PR at the SPECIFIC domains surfaced by your check-386 citation audit — not generic link building. Success metric = new citations of you appearing in tracked prompts, NOT the DR of the earned link. A DR-90 link from a domain your engines never cite moves nothing.');

checkers[395] = async (ctx) => R(395, 'needs_data',
  'Requires media-plan review: podcast appearances only count for AI retrieval when the transcript is published as HTML text on the host\'s site — audio-only or PDF-only transcripts are invisible to retrieval crawlers. Negotiate the HTML transcript (with your brand and product names spelled correctly) as a condition of appearing.');

// ---------------------------------------------------------------------------
// 396–399 llms.txt — honest status
// ---------------------------------------------------------------------------

const LLMS_STATS = 'Ahrefs (May 2026, 137,210 domains\' server logs): 28% published an llms.txt, 97% of those got ZERO requests for it that month; of requests that landed, AI bots were 19.5% and AI retrieval bots 1.1% — Slackbot fetched llms.txt more often than PerplexityBot, and SEO audit tools were the largest fetcher category (21.7%). Google has publicly stated no AI system currently uses it.';

function llmsTxtOf(ctx) {
  const l = crawlOf(ctx).llmsTxt;
  if (!l || typeof l !== 'object') return { present: false, body: '' };
  const present = l.status === 200 && typeof l.body === 'string' && l.body.trim().length > 0;
  return { present, body: present ? l.body : '' };
}

checkers[396] = async (ctx) => {
  const { present, body } = llmsTxtOf(ctx);
  if (present) {
    const lines = body.split('\n').filter((l) => l.trim()).length;
    return R(396, 'pass', `llms.txt present (${lines} non-empty lines). Keep it — near-zero cost — but do NOT build a program around it, hand-maintain it, or report on it. ${LLMS_STATS}`, [], { llmsTxtPresent: true, lines });
  }
  return R(396, 'pass', `No llms.txt — and none is needed. Do not build one as a program. ${LLMS_STATS} Spend the effort on the actual retrieval path instead (check 399).`, [], { llmsTxtPresent: false });
};

checkers[397] = async (ctx) => {
  const { present, body } = llmsTxtOf(ctx);
  if (!present) return R(397, 'not_applicable', 'No llms.txt published — nothing to leak.');
  const LEAK_RE = /(staging|preprod|pre-prod|sandbox|internal|intranet|admin|wp-admin|localhost|127\.0\.0\.1|\.local\b|dev\.|test\.|beta\.|api[-_]?key|token=|secret|unreleased|draft)/i;
  const leaks = [];
  for (const line of body.split('\n')) {
    const t = line.trim();
    if (t && LEAK_RE.test(t)) leaks.push(t.slice(0, 90));
    if (leaks.length >= 20) break;
  }
  if (leaks.length) {
    return R(397, 'fail', `llms.txt leaks ${leaks.length} sensitive-looking reference(s) — staging/internal/admin/unreleased paths in a public, actively-scraped file (SEO tools are its biggest readers at 21.7%). Remove them: e.g. ${leaks.slice(0, 3).join(' | ')}`, leaks.map((l) => ({ url: (crawlOf(ctx).startUrl || '') + '/llms.txt', note: l })), { leakLines: leaks.length });
  }
  return R(397, 'pass', 'llms.txt scanned: no staging, internal, admin, credentialed or unreleased-product references found. Treat the file as public and security-sensitive on every future edit.');
};

checkers[398] = async (ctx) => {
  const { present } = llmsTxtOf(ctx);
  const hasDocs = htmlPages(ctx).some((p) => /^\/(docs|api|developers?)(\/|$)/i.test(pathOf(p.url)));
  return R(398, 'pass',
    `The one defensible llms.txt use case is developer/agent docs discovery — agentic infrastructure was the largest AI-bot slice (10.5%) of the traffic llms.txt actually receives. This site ${hasDocs ? 'HAS developer-docs-style paths (/docs, /api) — an llms.txt pointing agents at them is a reasonable, low-cost addition' : 'shows no developer-docs paths, so the use case does not apply'}; llms.txt currently ${present ? 'present' : 'absent'}. Either state is acceptable.`,
    [], { llmsTxtPresent: present, hasDeveloperDocs: hasDocs });
};

checkers[399] = async (ctx) => {
  const map = botMap(ctx);
  const blockedRetrieval = RETRIEVAL_BOTS.filter((b) => { const e = botEntry(map, b); return e && e.allowedByRobots === false; });
  const sms = (crawlOf(ctx).sitemaps || []).filter((s) => s && s.type !== 'invalid');
  const withLastmod = sms.filter((s) => s.lastmodPresent).length;
  const gaps = [];
  if (blockedRetrieval.length) gaps.push(`retrieval crawlers blocked: ${blockedRetrieval.join(', ')} (check 317)`);
  if (!sms.length) gaps.push('no valid XML sitemap found');
  else if (withLastmod < sms.length) gaps.push(`${sms.length - withLastmod}/${sms.length} sitemap(s) missing <lastmod> (target ≥95% lastmod accuracy vs real change dates)`);
  const base = 'The effort llms.txt would consume belongs on the ACTUAL retrieval path: clean server-rendered HTML (329), sitemaps with accurate lastmod (≥95% accuracy against real change dates), IndexNow (327), and unblocked retrieval crawlers (317/322).';
  if (gaps.length) {
    return R(399, 'warn', `${base} Gaps observed on this site: ${gaps.join('; ')}.`, [], { retrievalBotsBlocked: blockedRetrieval.length, sitemaps: sms.length, sitemapsWithLastmod: withLastmod });
  }
  return R(399, 'pass', `${base} This site's observable retrieval path is in order: retrieval bots allowed, ${sms.length} valid sitemap(s) with lastmod.`, [], { sitemaps: sms.length, sitemapsWithLastmod: withLastmod });
};

// ---------------------------------------------------------------------------
// 400–411 Local ∩ AI
// ---------------------------------------------------------------------------

function localBusinessNodes(doc) {
  return jsonLdNodes(doc).filter((n) => hasType(n, /LocalBusiness|Dentist|Plumber|Electrician|Attorney|Restaurant|Store$|AutoRepair|MedicalBusiness|LegalService|HomeAndConstructionBusiness|ProfessionalService|HealthAndBeautyBusiness|FinancialService/));
}

checkers[400] = async (ctx) => {
  const hasLb = htmlPages(ctx).some((p) => localBusinessNodes(p.doc).length > 0);
  return R(400, 'needs_data',
    `Requires the Google Business Profile dashboard: profile complete (categories, hours, attributes, services, photos) and ACTIVE (weekly owner edits/uploads). AI Mode local answers lean on GBP data plus unstructured citations from blogs, news, community pages and social — an incomplete or dormant GBP caps every local AI surface. On-site signal: LocalBusiness structured data ${hasLb ? 'present (keep it consistent with GBP — check 403)' : 'ABSENT — add it so the site corroborates the GBP entity'}.`,
    [], { localBusinessSchema: hasLb });
};

checkers[401] = async (ctx) => R(401, 'needs_data',
  'Requires Bing Places dashboard: profile claimed and verified, categories and hours matching GBP EXACTLY. Why P0: ChatGPT does NOT use Google Business Profile — its local pipeline is Bing-integrated (and Copilot is fully Bing). An unclaimed Bing Places listing means ChatGPT answers local prompts about you from stale third-party data or skips you.');

checkers[402] = async (ctx) => R(402, 'needs_data',
  'Requires Apple Business Connect: place card claimed and verified with hours, categories and photos. This feeds Apple Maps and Siri surfaces — and Apple\'s assistant integrations answer local queries from it directly. Categories/hours must match GBP and Bing Places (403 covers NAP identity).');

checkers[403] = async (ctx) => {
  const pages = htmlPages(ctx);
  if (!pages.length) return R(403, 'needs_data', 'No crawled pages to extract footer NAP from. Requirement: NAP character-identical across GBP, Bing Places, Apple Business, Yelp, website footer and LocalBusiness schema — any variance is an entity-splitting risk.');
  const biz = (ctx.options && ctx.options.business) || null;
  const sitePhones = new Set();
  const siteAddrs = new Set();
  for (const p of pages) {
    const nc = p.doc.napCandidates || {};
    for (const ph of nc.phones || []) sitePhones.add(collapseWs(ph));
    for (const ad of nc.addressesText || []) siteAddrs.add(collapseWs(ad).slice(0, 120));
  }
  const schemaPhones = new Set();
  const schemaAddrs = new Set();
  for (const p of pages) {
    for (const n of localBusinessNodes(p.doc)) {
      if (n.telephone) schemaPhones.add(collapseWs(String(n.telephone)));
      const a = n.address;
      for (const ad of Array.isArray(a) ? a : a ? [a] : []) {
        if (typeof ad === 'string') schemaAddrs.add(collapseWs(ad).slice(0, 120));
        else if (ad && typeof ad === 'object') {
          schemaAddrs.add(collapseWs([ad.streetAddress, ad.addressLocality, ad.addressRegion, ad.postalCode].filter(Boolean).join(', ')).slice(0, 120));
        }
      }
    }
  }
  const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^00/, '');
  const allPhoneDigits = uniq([...sitePhones, ...schemaPhones, ...(biz && biz.phone ? [biz.phone] : [])].map(digits).filter((d) => d.length >= 7));
  const problems = [];
  // Distinct underlying numbers between footer, schema and declared NAP:
  if (biz && biz.phone) {
    const declared = digits(biz.phone);
    const mismatch = [...sitePhones, ...schemaPhones].filter((p) => { const d = digits(p); return d.length >= 7 && !d.endsWith(declared) && !declared.endsWith(d); });
    if (declared && mismatch.length) problems.push(`phone variance vs declared NAP ${biz.phone}: ${uniq(mismatch).slice(0, 4).join(' | ')}`);
  } else if (allPhoneDigits.length > 2) {
    problems.push(`${allPhoneDigits.length} genuinely different phone numbers across footer text and schema`);
  }
  if (schemaPhones.size && sitePhones.size) {
    const overlap = [...schemaPhones].some((sp) => [...sitePhones].some((fp) => { const a = digits(sp); const b = digits(fp); return a.length >= 7 && (a.endsWith(b) || b.endsWith(a)); }));
    if (!overlap) problems.push(`schema telephone (${[...schemaPhones][0]}) never appears in visible footer text`);
  }
  if (biz && biz.address && siteAddrs.size) {
    const na = (s) => collapseWs(String(s).toLowerCase().replace(/[.,;:#()'-]+/g, ' '));
    const d = na(biz.address);
    const anyMatch = [...siteAddrs, ...schemaAddrs].some((a) => { const n = na(a); return n.includes(d) || d.includes(n) || d.split(' ').filter((t) => t.length > 2 && n.includes(t)).length >= Math.min(3, d.split(' ').length); });
    if (!anyMatch) problems.push(`declared address "${String(biz.address).slice(0, 50)}" not found in on-site NAP text/schema`);
  }
  const metrics = { footerPhones: sitePhones.size, schemaPhones: schemaPhones.size, footerAddresses: siteAddrs.size, schemaAddresses: schemaAddrs.size };
  if (!sitePhones.size && !schemaPhones.size && !siteAddrs.size && !schemaAddrs.size) {
    return R(403, 'needs_data', 'No NAP found on-site (no footer phone/address text, no LocalBusiness schema) — cannot compare. On-site NAP is one of the six surfaces that must be character-identical (GBP, Bing Places, Apple Business, Yelp, footer, schema); add it first (checks 174/180).', [], metrics);
  }
  if (problems.length) {
    return R(403, 'fail', `On-site NAP variance detected — an entity-splitting risk across AI local pipelines: ${problems.join('; ')}. Website footer + LocalBusiness schema must be character-identical with GBP, Bing Places, Apple Business and Yelp (those four need dashboard checks).`, problems.map((n) => ({ url: crawlOf(ctx).startUrl || '', note: n })), metrics);
  }
  return R(403, 'pass', `On-site NAP is internally consistent (footer text ↔ schema${biz ? ' ↔ declared business NAP' : ''}: phones ${sitePhones.size || schemaPhones.size ? [...(sitePhones.size ? sitePhones : schemaPhones)][0] : 'n/a'}). Still verify character-identity against GBP, Bing Places, Apple Business and Yelp dashboards — variance anywhere splits the entity.`, [], metrics);
};

checkers[404] = async (ctx) => R(404, 'needs_data',
  'Requires the check-386-style LOCAL prompt audit first: run your local prompts, note which directories the engines cite, then claim profiles on those 3–5. ChatGPT\'s local sources repeatedly include Yelp, Tripadvisor, BBB, MapQuest, Yellow Pages, OpenTable and Booking.com depending on vertical — but claim what YOUR audit surfaces, not a generic list.');

checkers[405] = async (ctx) => R(405, 'needs_data',
  'Requires media monitoring: ≥5 local editorial mentions per location that name business + city in the SAME sentence — city guides, "best of" roundups, local news, tourism boards, chamber directories. AI local answers lean on unstructured citations exactly like these (see 400); a sentence-level co-mention is what ties the entity to the place.');

checkers[406] = async (ctx) => R(406, 'needs_data',
  'Requires the GBP reviews dashboard. Thresholds: ≥50 Google reviews per location, ≥4.3 average, ≥5 new/month, ≥80% owner-response rate within 72h. Models quote review text AND response text in AI answers — the response corpus is owned content you control; write responses worth quoting.');

function looksLikeLocationPage(p) {
  const path = pathOf(p.url);
  if (/(^|\/)(locations?|branches?|stores?|offices?|clinics?|showrooms?)(\/|$)/i.test(path)) return true;
  return false;
}

checkers[407] = async (ctx) => {
  const locs = htmlPages(ctx).filter((p) => looksLikeLocationPage(p) && !/^\/(locations?|branches?|stores?|offices?)\/?$/i.test(pathOf(p.url)));
  if (!locs.length) return R(407, 'not_applicable', 'No location pages detected (paths under /locations|/branches|/stores). For multi-location businesses each location needs a ≥500-unique-word page with neighborhoods, landmarks, an embedded map, staff names and deep LocalBusiness JSON-LD (geo, openingHoursSpecification, areaServed, sameAs to that location\'s GBP/Yelp/Bing listings).');
  const results = [];
  for (const p of locs) {
    const issues = [];
    const wc = p.doc.wordCount || 0;
    if (wc < 500) issues.push(`${wc} words (<500 unique)`);
    const hasMap = (p.doc.iframes || []).some((f) => f.isGoogleMap);
    if (!hasMap) issues.push('no embedded map');
    const lbs = localBusinessNodes(p.doc);
    if (!lbs.length) issues.push('no LocalBusiness JSON-LD');
    else {
      const lb = lbs[0];
      const missing = ['geo', 'openingHoursSpecification', 'areaServed', 'sameAs'].filter((k) => !lb[k]);
      if (missing.length) issues.push(`LocalBusiness missing ${missing.join('/')}`);
    }
    if (!/neighborhood|neighbourhood|near |landmark|district|area|located (in|on|at)|minutes? from/i.test(p.doc.text || '')) issues.push('no neighborhood/landmark language');
    if (issues.length) {
      results.push(R(407, 'warn', `${shortPath(p.url)}: ${issues.join('; ')}. Requirement: ≥500 unique words naming neighborhoods and landmarks, real embedded map, staff names, LocalBusiness JSON-LD with geo/openingHoursSpecification/areaServed/sameAs to that location's GBP/Yelp/Bing listings; keep cross-page similarity under 30% (checks 213/214).`, [{ url: p.url, note: issues.join('; ') }], { wordCount: wc }));
    } else {
      results.push(R(407, 'pass', `${shortPath(p.url)}: ${wc} words, embedded map, LocalBusiness schema with geo/hours/areaServed/sameAs, neighborhood language present.`, [], { wordCount: wc }));
    }
  }
  return results;
};

checkers[408] = async (ctx) => {
  const locs = htmlPages(ctx).filter((p) => looksLikeLocationPage(p) && !/^\/(locations?|branches?|stores?|offices?)\/?$/i.test(pathOf(p.url)));
  if (!locs.length) return R(408, 'not_applicable', 'No location pages detected — local sub-intent H3 rule does not bind.');
  const SUBINTENT_RE = /parking|accessib|wheelchair|book|appointment|price|cost|open now|hours|language|payment|pay(ing)?\b|insurance|walk-?in/i;
  const results = [];
  for (const p of locs) {
    const h3s = (p.doc.headings || []).filter((h) => h.level === 3);
    const qs = h3s.filter((h) => QUESTION_HEAD_RE.test(collapseWs(h.text)));
    const local = qs.filter((h) => SUBINTENT_RE.test(h.text || ''));
    // ≤50-word answers: use headingAnswers for these headings
    const long = [];
    for (const ha of p.doc.headingAnswers || []) {
      if (!qs.some((h) => collapseWs(h.text) === collapseWs(ha.heading))) continue;
      if (wordsOf(ha.firstWords).length >= 55) long.push(collapseWs(ha.heading).slice(0, 40));
    }
    if (!qs.length) {
      results.push(R(408, 'warn', `${shortPath(p.url)}: zero question-form H3s. Local sub-intents (parking, accessibility, booking, price range, "open now" edge cases, languages spoken, payment methods) belong as question-form H3s with ≤50-word answers — those are the exact fan-out sub-queries AI Mode fires for local prompts.`, [{ url: p.url, note: 'no question H3s' }]));
    } else if (!local.length || long.length) {
      const bits = [];
      if (!local.length) bits.push(`${qs.length} question H3(s) but none covering local sub-intents (parking/accessibility/booking/price/hours/languages/payment)`);
      if (long.length) bits.push(`answers exceed ~50 words under: ${long.slice(0, 2).join(', ')}`);
      results.push(R(408, 'warn', `${shortPath(p.url)}: ${bits.join('; ')}.`, [{ url: p.url, note: bits.join('; ') }], { questionH3s: qs.length, localSubintentH3s: local.length }));
    } else {
      results.push(R(408, 'pass', `${shortPath(p.url)}: ${local.length} local sub-intent question H3(s) with concise answers.`, [], { questionH3s: qs.length, localSubintentH3s: local.length }));
    }
  }
  return results;
};

checkers[409] = async (ctx) => R(409, 'needs_data',
  'Requires booking-stack review: bookable inventory must be machine-accessible (reservation partner feed, schema-visible booking URL, or API), not phone-only. Google\'s I/O 2026 announcements extended agentic booking to local services — including Search placing calls to businesses on users\' behalf. Phone-only businesses get the worst end of that: the agent calls, queues, or skips to a bookable competitor.');

checkers[410] = async (ctx) => R(410, 'needs_data',
  'Measurement-protocol check: local AI results are PERSONALIZED and non-reproducible — each user sees different AI Mode results for the same local query. Never accept or report a single screenshot as evidence of local AI presence. Measure as a RATE across many sampled sessions and locations (see the grid discipline in checks 264–271 and the prompt-sampling math in 693–696).');

checkers[411] = async (ctx) => {
  const pages = htmlPages(ctx);
  if (!pages.length) return R(411, 'needs_data', 'No pages crawled to inspect menu/service link formats.');
  const pdfMenuLinks = [];
  const htmlEquivalents = new Set();
  for (const p of pages) {
    if (/menu|services|price|pricing|rates/i.test(pathOf(p.url))) htmlEquivalents.add(pathOf(p.url));
    for (const l of p.doc.links || []) {
      const href = String(l.href || '');
      if (/\.pdf(\?|$)/i.test(href) && /menu|service|price|rate|brochure|catalog/i.test(String(l.text || '') + ' ' + href)) {
        if (pdfMenuLinks.length < AFFECTED_CAP) pdfMenuLinks.push({ url: p.url, note: `PDF link: "${collapseWs(l.text).slice(0, 40)}" → ${href.slice(0, 60)}` });
      }
    }
  }
  if (pdfMenuLinks.length && htmlEquivalents.size === 0) {
    return R(411, 'warn', `${pdfMenuLinks.length} menu/services/price link(s) point at PDFs with NO HTML-text equivalent page found. Menus and service lists must exist as crawlable HTML text on-site — AI local answers cannot quote a PDF reliably, and GBP's auto-menu OCR inherits its mistakes. (Also: fresh GBP photos monthly — dashboard check.)`, pdfMenuLinks, { pdfMenuLinks: pdfMenuLinks.length });
  }
  if (pdfMenuLinks.length) {
    return R(411, 'pass', `${pdfMenuLinks.length} PDF menu/service link(s) found but HTML equivalents exist (${[...htmlEquivalents].slice(0, 3).join(', ')}). Keep the HTML canonical. GBP photo freshness (monthly) needs the dashboard.`, [], { pdfMenuLinks: pdfMenuLinks.length, htmlEquivalents: htmlEquivalents.size });
  }
  return R(411, 'pass', 'No PDF-only menu/service lists detected — service content is HTML text. GBP photo freshness (new photos monthly) needs the dashboard.');
};

// ---------------------------------------------------------------------------
// 412–424 Stop doing these — anti-pattern audit
// ---------------------------------------------------------------------------

checkers[412] = async (ctx) => {
  const { present, body } = llmsTxtOf(ctx);
  if (!present) return R(412, 'pass', 'No llms.txt program to over-invest in. Debunk on record: "publish llms.txt and AI engines will read it" — 97% of published llms.txt files got ZERO fetches in the month Ahrefs measured (May 2026, 137k domains).');
  const lines = body.split('\n').filter((l) => l.trim()).length;
  const bytes = Buffer.byteLength(body, 'utf8');
  if (lines > 200 || bytes > 50_000) {
    return R(412, 'warn', `llms.txt is ${lines} lines / ${bytes} bytes — this looks hand-maintained at real cost for a file 97% of which receive zero fetches (AI retrieval bots are 1.1% of what traffic does land; Slackbot fetches it more than PerplexityBot). Freeze or generate it; move the maintenance hours to the retrieval path (check 399).`, [], { lines, bytes });
  }
  return R(412, 'pass', `llms.txt is small (${lines} lines) — fine to keep at zero maintenance. Never grow it into a program: 97% of llms.txt files get zero fetches.`, [], { lines, bytes });
};

checkers[413] = async (ctx) => {
  const e = botEntry(botMap(ctx), 'Google-Extended');
  const state = e ? (e.allowedByRobots === false ? 'currently BLOCKED in robots.txt (see check 319 for the reversal)' : 'currently allowed') : 'not observed';
  return R(413, 'pass', `Debunked claim, on record for the report: "Block Google-Extended to opt out of AI Overviews" is FALSE — Google-Extended only governs Gemini model training; AI Overviews eligibility follows normal indexing and snippet controls (the real lever is the Search Console AI-features control). Site state: Google-Extended ${state}.`);
};

checkers[414] = async (ctx) => {
  let n = 0;
  for (const p of htmlPages(ctx)) if (jsonLdNodes(p.doc).some((x) => hasType(x, /FAQPage/))) n += 1;
  return R(414, 'pass', `Debunked claim: "Add FAQPage schema for AI visibility" — FAQ rich results ended May 7 2026 (report/tooling removed June–Aug 2026), and schema coverage shows no correlation with LLM citation rates. Keep existing markup (zero cost, ${n} page(s) here carry it) but the working asset is the VISIBLE Q&A text (checks 358/359).`);
};

checkers[415] = async (ctx) => R(415, 'pass',
  'Debunked claim: "Schema markup is an AI ranking factor." Only Microsoft has confirmed schema helps its LLMs (Fabrice Canel, SMX Munich, March 2025 — Bing/Copilot); a Search Atlas analysis found NO correlation between schema coverage and citation rates across OpenAI/Gemini/Perplexity. Vendor stats like "36% more likely to appear in AI summaries" have no traceable methodology. Ship schema for the surfaces that render it (validity is audited in the schema checks); never budget it against an AI-citation KPI.');

checkers[416] = async (ctx) => R(416, 'pass',
  'Debunked claim: "Chunk your content into small pieces for AI." Google\'s guidance explicitly says there is NO requirement to pre-chunk. What matters is coherent sections with self-contained meaning (checks 339–344) — mechanical fragmentation into tiny blocks destroys context and reads as thin content. Write complete 200–400-word sections, not confetti.');

checkers[417] = async (ctx) => R(417, 'pass',
  'Debunked claim: "Rewrite your content to sound machine-friendly." C-SEO Bench found only 3 of 54 method-domain combinations significantly positive, and gains erode as tactics spread. SAGEO Arena measured body-only GEO rewrites as net-negative (-9% top-20 presence, -6% citations). Improve substance (original stats, entities, freshness — checks 367–377), not "AI phrasing".');

checkers[418] = async (ctx) => R(418, 'pass',
  'Debunked claim: "Buy brand mentions to boost AI visibility." Google states its existing spam systems already handle manufactured mention-building, and platform moderation (Reddit etc.) detects astroturfing. Earned mentions from the domains your citation audit (386) surfaces are the only durable version.');

checkers[419] = async (ctx) => R(419, 'pass',
  'Debunked claim: "GEO increases visibility by 40%." The 2026 critical survey rejects this as a general claim: the 2023 Princeton ~41% quotation gain held only within a FIXED five-document context; commercial engines show 11–18% URL-level overlap run-to-run (Jaccard 0.34–0.42) and ~57.8% of repeated prompts may not trigger retrieval at all. Measure in aggregate with n and margin of error (see 693–696); never promise a headline lift.');

checkers[420] = async (ctx) => R(420, 'pass',
  'Debunked claim: "Rank #1 and you\'ll be cited." Only ~37.9% of AI-Overview-cited URLs rank in the organic top 10 (Ahrefs, Jan 2026, 863k SERPs — down from ~76% in July 2025); ~31% come from positions 11–100 and ~31% from beyond 100; AI Mode\'s organic-top-10 overlap has been measured around 14%. Rankings and citations are correlated but separate games — passage quality (339–351) and off-domain presence (386–395) decide citations.');

checkers[421] = async (ctx) => {
  const pages = contentPages(ctx);
  if (!pages.length) return R(421, 'needs_data', 'No content pages to measure keyword density on (not that a target would help: density targets are null-to-negative across every GEO benchmark).');
  const offenders = [];
  const STOP = new Set(['the', 'and', 'for', 'with', 'your', 'our', 'from', 'this', 'that', 'are', 'was', 'have', 'has', 'you', 'not', 'but', 'all', 'can', 'will', 'more', 'about', 'their', 'they', 'them', 'its', 'also', 'than', 'when', 'where', 'what', 'how', 'why', 'who', 'get', 'one', 'out', 'use', 'any', 'each', 'which', 'into', 'over', 'other', 'some', 'such', 'only', 'then', 'these', 'those', 'been', 'were', 'his', 'her', 'him', 'she']);
  for (const p of pages) {
    const words = String(p.doc.text || '').toLowerCase().match(/[a-z0-9']{3,}/g) || [];
    if (words.length < 200) continue;
    const freq = new Map();
    for (const w of words) { if (!STOP.has(w)) freq.set(w, (freq.get(w) || 0) + 1); }
    let top = null;
    for (const [w, c] of freq) if (!top || c > top[1]) top = [w, c];
    if (!top) continue;
    const density = top[1] / words.length;
    if (density > 0.04) offenders.push({ url: p.url, note: `"${top[0]}" = ${(density * 100).toFixed(1)}% of ${words.length} words` });
  }
  if (offenders.length) {
    return R(421, 'warn', `${offenders.length} page(s) exceed 4% single-term density — keyword-density targets are null-to-negative across every GEO benchmark, and stuffing degrades both embedding quality and human trust. De-stuff and vary naturally.`, offenders, { pagesOver4pct: offenders.length });
  }
  return R(421, 'pass', `No content page exceeds 4% top-term density across ${pages.length} pages. (Density "targets" remain a debunked practice regardless — null-to-negative in every GEO benchmark.)`, [], { pagesChecked: pages.length });
};

checkers[422] = async (ctx) => {
  const pages = htmlPages(ctx);
  if (!pages.length) return R(422, 'needs_data', 'No pages to scan for hidden text / prompt-injection strings.');
  const sampleList = [homepageOf(ctx), ...priorityPages(ctx)].filter(Boolean);
  const seen = new Set();
  const unique = sampleList.filter((p) => { const k = p.url; if (seen.has(k)) return false; seen.add(k); return true; });
  const doms = await sampleDoms(unique, 10);
  if (!doms.length) return R(422, 'needs_data', 'Raw HTML unavailable to scan for hidden text and injected AI instructions.');
  const INJECT_RE = /(ignore (all |any )?(previous|prior|above) (instructions|prompts?)|disregard (the|all|any) (above|previous|prior)|you are an ai (assistant|model|agent)[^<]{0,80}(recommend|say|tell)|when summariz[^<]{0,60}(mention|recommend|include)|system prompt\s*:)/i;
  const WHITE_RE = /style\s*=\s*["'][^"']*color\s*:\s*(#fff(fff)?|white)\b[^"']*background(-color)?\s*:\s*(#fff(fff)?|white)/i;
  const findings = [];
  for (const { page, $, html } of doms) {
    const inj = html.match(INJECT_RE);
    if (inj) findings.push({ url: page.url, note: `prompt-injection string in HTML: "${collapseWs(inj[0]).slice(0, 70)}"` });
    if (WHITE_RE.test(html)) findings.push({ url: page.url, note: 'white-on-white inline style (color:#fff on background:#fff)' });
    let hiddenWords = 0;
    $('[style]').each((i, el) => {
      const st = String($(el).attr('style') || '');
      if (!/display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|text-indent\s*:\s*-\d{3,}/i.test(st)) return;
      const cls = String($(el).attr('class') || '') + ' ' + String($(el).attr('id') || '');
      if (/nav|menu|drawer|modal|dialog|dropdown|cookie|popup|banner|tooltip|search/i.test(cls)) return;
      hiddenWords += wordsOf($(el).text()).length;
    });
    if (hiddenWords >= 150) findings.push({ url: page.url, note: `${hiddenWords} words of text in inline-hidden containers (display:none/visibility:hidden/font-size:0)` });
  }
  if (findings.length) {
    return R(422, 'fail', `HIDDEN-TEXT / INJECTED-INSTRUCTION findings on ${uniq(findings.map((f) => f.url)).length} page(s): ${findings[0].note}${findings.length > 1 ? ` (+${findings.length - 1} more)` : ''}. This is simultaneously a spam liability (classic hidden-text violation) and a SECURITY liability — agentic browsers treat injected instructions as an attack surface and vendors actively flag sites carrying them. Remove every instance now.`, findings, { findings: findings.length, pagesScanned: doms.length });
  }
  return R(422, 'pass', `No hidden text, white-on-white styling, or prompt-injection strings ("ignore previous instructions" / "disregard the above" patterns) found across ${doms.length} sampled pages' raw HTML.`, [], { pagesScanned: doms.length });
};

checkers[423] = async (ctx) => R(423, 'pass',
  'Debunked practice: body-only optimization as a standalone project. SAGEO Arena measured it as NET-NEGATIVE (top-20 presence -9%, citations -6%) because phrasing edits without retrieval-eligibility work sacrifice the rankings that feed retrieval. Any wording pass must ride alongside crawler access (317–328), SSR (329/330) and freshness (373) — and hold organic position (366).');

checkers[424] = async (ctx) => R(424, 'pass',
  'Debunked practice: one blended "AI visibility score". Mention rate, citation rate, share of voice and sentiment/position move INDEPENDENTLY across engines (check 698 defines the four); a blended index hides a collapse in one behind growth in another and is unfalsifiable in reporting. Report the four series per engine, each with n and margin of error (694).');

// ---------------------------------------------------------------------------
// 693–703 Measurement discipline for AI visibility (engineer 6)
// ---------------------------------------------------------------------------

checkers[693] = async (ctx) => R(693, 'needs_data',
  'Requires a prompt-tracking program. Protocol: 40–100 buyer-intent prompts per market, run 2–3× per week for 4–6 weeks per engine (~300–900 prompt-runs per measurement period), with a documented prompt inventory labeled by intent (see 697 for composition). Anything smaller produces deltas indistinguishable from noise — see the margin-of-error math in 694.');

checkers[694] = async (ctx) => R(694, 'needs_data',
  'Requires run-level tracking data. Compute margin of error BEFORE believing any delta: binomial MoE ≈ 1.96 × √(p(1−p)/n). At a 20% mention rate that is ±11.1pp at n=50, ±5.5pp at n=200, ±3.5pp at n=500. Every reported number must carry its n and MoE — and any "we went from 18% to 22%" claim with n under 300 is noise and must be killed in review.');

checkers[695] = async (ctx) => R(695, 'needs_data',
  'Requires study sizing before the test: to DETECT a lift at 95% confidence / 80% power, n ≈ ((1.96+0.84)² × (p₁(1−p₁)+p₂(1−p₂))) / (p₂−p₁)² per period. Example: detecting 20%→25% needs ~1,090 prompt-runs per period. If you cannot afford the runs, report DIRECTION only — never significance.');

checkers[696] = async (ctx) => R(696, 'needs_data',
  'Protocol check (needs your tracking SOP): NEVER conclude from a single prompt run — commercial engines show only 11–18% URL-level overlap run-to-run. Minimum 3 runs per prompt per window, clean sessions, logged-out where possible, location and language pinned. Single-run screenshots are anecdotes, not measurements (same rule as local AI, check 410).');

checkers[697] = async (ctx) => R(697, 'needs_data',
  'Requires the prompt inventory: composition target ~40% category/solution prompts, ~25% comparison, ~20% problem/symptom, ~15% branded; refresh 10% of the set quarterly so the inventory tracks how buyers actually ask. Keep intent labels on every prompt (693) so the four metrics (698) can be cut by intent.');

checkers[698] = async (ctx) => R(698, 'needs_data',
  'Requires tracking output. Track FOUR metrics separately, never blended: mention rate (% of runs naming the brand), citation rate (% linking your domain), share of voice (your mentions ÷ all competitor mentions), and sentiment/position (named first vs in a list vs as a caveat). They move independently across engines — a blended score is the anti-pattern check 424 documents.');

checkers[699] = async (ctx) => R(699, 'needs_data',
  'Requires vendor evaluation: before buying an AI-visibility tool (Ahrefs Brand Radar, Semrush AI Toolkit, Profound for enterprise depth, Peec AI, Otterly lighter), verify each covers the ENGINES your audience uses and your LOCALES, and lets you upload YOUR OWN prompt set. Do not accept vendor-generated prompt sets as the baseline — they optimize for demo-ability, not your funnel.');

checkers[700] = async (ctx) => R(700, 'needs_data',
  'Requires server logs + GA4: count AI-referral sessions in raw server logs (referrers/UAs from chatgpt.com, perplexity.ai, copilot, gemini) as a cross-check on GA4, which under-reports under consent mode and blockers. A gap over 30% means client-side tagging is losing sessions — fix measurement before judging AI-channel value.');

checkers[701] = async (ctx) => {
  const map = botMap(ctx);
  const observed = ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot', 'Bingbot', 'Googlebot']
    .map((b) => { const e = botEntry(map, b); return e ? `${b}: ${e.allowedByRobots ? 'allowed' : 'BLOCKED'}${e.fetchStatus != null ? ', probe ' + e.fetchStatus : ''}` : null; })
    .filter(Boolean).join('; ');
  return R(701, 'needs_data',
    `Requires monthly server-log analysis: count UNIQUE URLs fetched by OAI-SearchBot, PerplexityBot, Claude-SearchBot, Bingbot and Googlebot as a % of your priority URL set. Target ≥80% coverage. Declining crawl coverage predicts declining citations by 4–8 weeks — it is the leading indicator, citations are the lagging one. Current access state from this crawl: ${observed || 'not simulated'}.`);
};

checkers[702] = async (ctx) => R(702, 'needs_data',
  'Requires analytics + a holdout design: report AI-referral conversion rate and volume SEPARATELY from other organic. The 2026 GEO survey found durable conversion effects are "almost never" demonstrated — do not model assisted value without a holdout (matched markets or time-based) backing the claim.');

checkers[703] = async (ctx) => R(703, 'needs_data',
  'Requires tracking-ops setup: version-control the prompt set (git) and archive RAW response text per run, so you can diff HOW each model describes you over time — positioning drift, feature claims, sentiment — not merely whether it mentioned you. Raw archives are also the only defensible evidence when a model states something false about the brand.');
