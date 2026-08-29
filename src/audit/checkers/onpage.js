// src/audit/checkers/onpage.js
// On-page / content / trust / CRO automated checkers.
// Covers engineer-1 on-page + content (77-114 automatable subset),
// engineer-5 DNI safety + CRO (570-576, 583-592), and engineer-6
// content design / trust / CRO heuristics (649, 668, 704-735 subset).
// Contract: export const checkers = { [id]: async (ctx) => CheckResult|CheckResult[] }

import { fetchUrl } from '../../crawler/fetcher.js';

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function collapseWs(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

function normUrl(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    const u = new URL(url);
    u.hash = '';
    let path = u.pathname || '/';
    if (path.length > 1) path = path.replace(/\/+$/, '');
    if (path === '/') path = '';
    return `${u.protocol}//${u.hostname.toLowerCase()}${u.port ? ':' + u.port : ''}${path}${u.search}`;
  } catch {
    return String(url).split('#')[0].replace(/\/+$/, '').toLowerCase();
  }
}

function pathOf(url) {
  try {
    return (new URL(url).pathname || '/').toLowerCase();
  } catch {
    return String(url || '').toLowerCase();
  }
}

function rawPathOf(url) {
  try {
    return new URL(url).pathname || '/';
  } catch {
    return String(url || '');
  }
}

function segmentsOf(url) {
  return pathOf(url).split('/').filter(Boolean);
}

function shortPath(url) {
  const p = rawPathOf(url);
  return p.length > 60 ? p.slice(0, 57) + '…' : p || '/';
}

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'your', 'our', 'from', 'best', 'top', 'near',
  'in', 'of', 'a', 'an', 'to', 'on', 'at', 'by', 'or', 'we', 'you', 'is',
  'are', 'it', 'this', 'that', 'services', 'service', 'company', 'llc', 'ltd',
]);

function tokensOf(s) {
  return String(s || '')
    .toLowerCase()
    .split(/[^a-z0-9؀-ۿ]+/i)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

function wordsOf(s) {
  return String(s || '').split(/\s+/).filter(Boolean);
}

function firstSentence(s) {
  const t = collapseWs(s);
  const m = t.match(/^[^.!?]{1,400}[.!?]/);
  return m ? m[0] : t.slice(0, 200);
}

function sample(arr, n, sep) {
  return (arr || []).slice(0, n).join(sep || ', ');
}

function uniq(arr) {
  return [...new Set(arr || [])];
}

// Phone helpers ------------------------------------------------------------

function phoneDigits(s) {
  let v = String(s || '');
  if (/^tel:/i.test(v)) v = v.replace(/^tel:/i, '');
  try { v = decodeURIComponent(v); } catch { /* keep raw */ }
  let d = v.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  return d;
}

function samePhone(a, b) {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  if (!da || !db) return false;
  if (da === db) return true;
  if (Math.min(da.length, db.length) < 7) return false;
  return da.endsWith(db) || db.endsWith(da);
}

function normAddress(s) {
  return collapseWs(String(s || '').toLowerCase().replace(/[.,;:#()\/\\'"-]+/g, ' '));
}

function addressMatches(declared, candidates) {
  const d = normAddress(declared);
  if (!d) return false;
  const dTokens = d.split(' ').filter(Boolean);
  for (const c of candidates || []) {
    const n = normAddress(c);
    if (!n) continue;
    if (n.includes(d) || d.includes(n)) return true;
    if (dTokens.length >= 3) {
      const hit = dTokens.filter((t) => n.includes(t)).length;
      if (hit / dTokens.length >= 0.8) return true;
    }
  }
  return false;
}

// JSON-LD helpers ----------------------------------------------------------

const JSONLD_CACHE = new WeakMap();

function jsonLdNodes(doc) {
  if (!doc || typeof doc !== 'object') return [];
  const hit = JSONLD_CACHE.get(doc);
  if (hit) return hit;
  const out = [];
  for (const block of doc.jsonLd || []) {
    if (!block || !block.parsed) continue;
    const stack = [block.parsed];
    let guard = 0;
    while (stack.length && guard < 5000) {
      guard += 1;
      const n = stack.pop();
      if (Array.isArray(n)) { for (const v of n) stack.push(v); continue; }
      if (!n || typeof n !== 'object') continue;
      if (n['@type']) out.push(n);
      for (const v of Object.values(n)) {
        if (v && typeof v === 'object') stack.push(v);
      }
    }
  }
  JSONLD_CACHE.set(doc, out);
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

function nodeName(v) {
  if (v == null) return '';
  if (typeof v === 'string') return collapseWs(v);
  if (Array.isArray(v)) return nodeName(v[0]);
  if (typeof v === 'object') return collapseWs(v.name || '');
  return '';
}

const BUSINESS_TYPE_RE = /(LocalBusiness|Organization|Store$|Dentist|Plumber|Electrician|Attorney|Physician|RealEstateAgent|AutoRepair|HomeAndConstructionBusiness|MedicalBusiness|LegalService|FinancialService|ProfessionalService|Restaurant|HealthAndBeautyBusiness)/;

// Flesch Reading Ease ------------------------------------------------------

function countSyllables(word) {
  let w = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/e$/, '');
  const groups = w.match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

function fleschStats(text) {
  const sentences = String(text || '')
    .split(/[.!?]+(?:\s+|$)/)
    .map((s) => collapseWs(s))
    .filter((s) => wordsOf(s).length >= 2);
  const words = wordsOf(text);
  if (!sentences.length || words.length < 30) return null;
  let syll = 0;
  for (const w of words) syll += countSyllables(w);
  const wps = words.length / sentences.length;
  const spw = syll / words.length;
  const fre = 206.835 - 1.015 * wps - 84.6 * spw;
  return {
    fre: Math.round(fre * 10) / 10,
    avgSentenceWords: Math.round(wps * 10) / 10,
    sentences: sentences.length,
    words: words.length,
  };
}

// Shingle similarity (check 97) --------------------------------------------

function shingleSet(text, n) {
  const words = String(text || '').toLowerCase().replace(/[^a-z0-9\s؀-ۿ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 4000);
  const set = new Set();
  for (let i = 0; i + n <= words.length; i++) set.add(words.slice(i, i + n).join(' '));
  return set;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  for (const s of small) if (big.has(s)) inter += 1;
  return inter / (a.size + b.size - inter);
}

// Result helpers -----------------------------------------------------------

function res(status, evidence, affected, metrics) {
  return { status, evidence, affected: (affected || []).slice(0, 50), metrics: metrics || null };
}

function na(evidence) {
  return res('not_applicable', evidence);
}

function needsData(evidence) {
  return res('needs_data', evidence);
}

function item(url, status, evidence, note) {
  return { status, evidence, affected: [{ url, note: note || '' }], metrics: null };
}

// ---------------------------------------------------------------------------
// Page classification / site model (memoized per crawl object)
// ---------------------------------------------------------------------------

const SERVICE_TOKEN_RE = /(^|[-_/])(services?|solutions?|what-we-do|treatments?|practice-areas?|pricing|plans?|repairs?|installations?|install|cleaning|plumbing|electrical|electrician|roofing|hvac|air-conditioning|landscaping|pest-control|movers?|moving|removals?|storage|renovation|painting|flooring|design|development|marketing|seo|consulting|consultancy|accounting|audit|legal|law|lawyer|attorney|dental|dentist|clinic|therapy|physio|training|courses?|catering|rental|hire|maintenance|waterproofing|glazing|joinery)([-_/]|$)/;
const LOCATION_TOKEN_RE = /(^|[-_/])(locations?|areas?|areas?-served|areas?-we-serve|service-areas?|branches|cities|city|near-me|neighbourhoods?|neighborhoods?)([-_/]|$)/;
const UTILITY_TOKEN_RE = /(^|[-_/])(contact(-us)?|about(-us)?|privacy(-policy)?|terms|cookies?|sitemap|careers?|jobs?|login|signin|sign-in|register|cart|checkout|account|search|thank-you|404|impressum)([-_/]|$)/;
const BLOG_TOKEN_RE = /(^|\/)(blog|news|articles?|insights|resources|posts?|guides?|journal|updates)(\/|$)/;
const CONTACT_RE = /(^|\/)contact(-us)?(\/|$)/;
const ABOUT_RE = /(^|\/)(about|about-us|who-we-are|our-story)(\/|$)/;
const TEAM_RE = /(^|\/)(team|our-team|staff|people|meet-the-team|our-people)(\/|$)/;
const PRESS_RE = /(^|\/)(press|newsroom|news-room|media-center|media-centre|press-releases?)(\/|$)/;
const CASESTUDY_RE = /(^|\/)(case-stud(y|ies)|success-stor(y|ies)|portfolio|projects?|our-work)(\/|$)/;
const NAME_RE = /\b[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}\b/g;
const QUESTION_HEADING_RE = /^(how|what|why|when|where|who|which|can|could|do|does|did|is|are|will|should|would)\b|\?\s*$/i;
const TRUST_TOKEN_RE = /(licen[cs]ed|licen[cs]e no|insured|certified|accredited|award|rated|5-star|five star|reviews?|testimonials?|guaranteed?|years of experience|years’ experience|since \d{4}|est\.? ?\d{4}|trusted)/i;
const DATE_TEXT_RE = /\b(20\d{2})-(\d{2})-(\d{2})\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b|\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(20\d{2})\b/gi;

const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

function visibleDates(text) {
  const out = new Set();
  const src = String(text || '').slice(0, 30000);
  let m;
  DATE_TEXT_RE.lastIndex = 0;
  while ((m = DATE_TEXT_RE.exec(src)) !== null) {
    if (m[1]) out.add(`${m[1]}-${m[2]}-${m[3]}`);
    else if (m[4]) out.add(`${m[6]}-${MONTHS[m[4].toLowerCase()]}-${String(m[5]).padStart(2, '0')}`);
    else if (m[8]) out.add(`${m[9]}-${MONTHS[m[8].toLowerCase()]}-${String(m[7]).padStart(2, '0')}`);
    if (out.size >= 20) break;
  }
  return out;
}

function isoDay(s) {
  const m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

const NONCOUNT_FIELD_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'fieldset']);

function countableFields(form) {
  return ((form && form.fields) || []).filter(
    (f) => f && !NONCOUNT_FIELD_TYPES.has(String(f.type || 'text').toLowerCase())
  );
}

function leadFormsOf(doc) {
  const out = [];
  for (const f of (doc && doc.forms) || []) {
    const fields = countableFields(f);
    if (!fields.length) continue;
    if (fields.some((fl) => String(fl.type).toLowerCase() === 'password')) continue;
    const names = fields.map((fl) => String(fl.name || '').toLowerCase());
    const action = String((f && f.action) || '').toLowerCase();
    const searchish =
      (fields.length === 1 && (names[0] === 'q' || names[0] === 's' || names[0].includes('search'))) ||
      action.includes('search');
    if (searchish) continue;
    out.push(f);
  }
  return out;
}

const SITE_CACHE = new WeakMap();

function buildSite(ctx) {
  const crawl = ctx && ctx.crawl ? ctx.crawl : {};
  const rawPages = ctx && ctx.helpers && Array.isArray(ctx.helpers.pages)
    ? ctx.helpers.pages
    : (Array.isArray(crawl.pages) ? crawl.pages.filter((p) => p && p.isHtml && p.doc) : []);
  const norm = ctx && ctx.helpers && typeof ctx.helpers.norm === 'function' ? ctx.helpers.norm : normUrl;

  const seen = new Set();
  const pages = [];
  for (const p of rawPages) {
    if (!p || !p.doc) continue;
    const key = norm(p.url);
    if (seen.has(key)) continue;
    seen.add(key);
    pages.push(p);
  }

  const business = ctx && ctx.options && ctx.options.business ? ctx.options.business : null;
  const cityName = business && business.city ? collapseWs(business.city) : '';
  const citySlug = cityName ? slugify(cityName) : '';
  const categoryTokens = uniq(tokensOf(business && business.category ? business.category : ''));

  const rootCandidates = [crawl.finalOrigin, crawl.origin, crawl.startUrl].filter(Boolean).map((u) => norm(u));
  let homepage = pages.find((p) => rootCandidates.includes(norm(p.url))) || null;
  if (!homepage) homepage = pages.find((p) => segmentsOf(p.url).length === 0) || pages[0] || null;

  const navTargets = new Set();
  const footerTargets = new Set();
  const contentInlinks = new Map(); // norm(target) -> Set(norm(source))
  const anchors = new Map(); // norm(target) -> [anchor texts] (content links)
  for (const p of pages) {
    const from = norm(p.url);
    for (const l of p.doc.links || []) {
      if (!l || !l.internal || !l.href) continue;
      const to = norm(l.href);
      if (!to || to === from) continue;
      if (l.position === 'nav' || l.position === 'header') navTargets.add(to);
      if (l.position === 'footer') footerTargets.add(to);
      if (l.position === 'content') {
        if (!contentInlinks.has(to)) contentInlinks.set(to, new Set());
        contentInlinks.get(to).add(from);
        const t = collapseWs(l.text || '');
        if (t) {
          if (!anchors.has(to)) anchors.set(to, []);
          anchors.get(to).push(t);
        }
      }
    }
  }

  const cls = new Map();
  for (const p of pages) {
    const key = norm(p.url);
    const path = pathOf(p.url);
    const segs = segmentsOf(p.url);
    const isHome = homepage ? key === norm(homepage.url) : segs.length === 0;
    const isContact = CONTACT_RE.test(path);
    const isAbout = ABOUT_RE.test(path);
    const isUtility = UTILITY_TOKEN_RE.test(path);
    const isBlogPath = BLOG_TOKEN_RE.test(path) || /\/20\d{2}\//.test(path);
    const hasArticleSchema = jsonLdNodes(p.doc).some((n) => hasType(n, /^(Article|BlogPosting|NewsArticle|TechArticle)$/));
    const isBlogIndex = isBlogPath && segs.length <= 1;
    const isArticle = hasArticleSchema || (isBlogPath && !isBlogIndex);
    const cityInPath = Boolean(
      citySlug &&
        segs.some((s) => s === citySlug || s.startsWith(citySlug + '-') || s.endsWith('-' + citySlug) || s.includes('-' + citySlug + '-'))
    );
    const isLocation = !isBlogPath && !isHome && (LOCATION_TOKEN_RE.test(path) || cityInPath) && !isContact && !isAbout;
    const isService = !isBlogPath && !isHome && SERVICE_TOKEN_RE.test(path) && !isContact && !isAbout;
    const isMoney = !isHome && !isContact && !isAbout &&
      (isService || isLocation || (navTargets.has(key) && !isUtility && !isBlogPath));
    cls.set(key, {
      isHome, isContact, isAbout, isUtility, isBlogPath, isBlogIndex,
      isArticle, isLocation, isService, isMoney, cityInPath, path, segs,
    });
  }

  const classOf = (p) => cls.get(norm(p.url)) || {};
  const site = {
    crawl, pages, homepage, norm, business, cityName, citySlug, categoryTokens,
    navTargets, footerTargets, contentInlinks, anchors, cls, classOf,
    moneyPages: pages.filter((p) => classOf(p).isMoney),
    locationPages: pages.filter((p) => classOf(p).isLocation),
    servicePages: pages.filter((p) => classOf(p).isService),
    articles: pages.filter((p) => classOf(p).isArticle),
    contactPages: pages.filter((p) => classOf(p).isContact),
    aboutPages: pages.filter((p) => classOf(p).isAbout),
    formPages: pages.filter((p) => leadFormsOf(p.doc).length > 0),
    indexablePages: pages.filter((p) => !(p.doc.metaRobots && p.doc.metaRobots.noindex)),
  };
  return site;
}

function getSite(ctx) {
  const key = ctx && ctx.crawl && typeof ctx.crawl === 'object' ? ctx.crawl : null;
  if (!key) return buildSite(ctx);
  let s = SITE_CACHE.get(key);
  if (!s) {
    s = buildSite(ctx);
    SITE_CACHE.set(key, s);
  }
  return s;
}

// Phone inventory across the site (powers 570-576, 718) --------------------

function phoneInventory(site) {
  const schemaPhones = new Map(); // digits -> {display, urls:Set}
  const telPhones = new Map();
  const textPhones = new Map();
  const add = (map, value, url) => {
    const d = phoneDigits(value);
    if (d.length < 7 || d.length > 16) return;
    if (!map.has(d)) map.set(d, { display: collapseWs(String(value).replace(/^tel:/i, '')), urls: new Set() });
    map.get(d).urls.add(url);
  };
  for (const p of site.pages) {
    for (const n of jsonLdNodes(p.doc)) {
      if (!hasType(n, BUSINESS_TYPE_RE) && !hasType(n, /ContactPoint/)) continue;
      const tels = [].concat(n.telephone || []);
      for (const t of tels) if (typeof t === 'string') add(schemaPhones, t, p.url);
    }
    for (const t of p.doc.telLinks || []) add(telPhones, t, p.url);
    for (const t of (p.doc.napCandidates && p.doc.napCandidates.phones) || []) add(textPhones, t, p.url);
  }
  return { schemaPhones, telPhones, textPhones };
}

function digitsSetMatch(aMap, bMap) {
  const out = [];
  for (const a of aMap.keys()) {
    for (const b of bMap.keys()) {
      if (a === b || (Math.min(a.length, b.length) >= 7 && (a.endsWith(b) || b.endsWith(a)))) out.push([a, b]);
    }
  }
  return out;
}

function describePhones(map, cap) {
  return [...map.entries()].slice(0, cap || 6).map(([d, v]) => `${v.display} (${d})`).join('; ');
}

export const checkers = {};

// ---------------------------------------------------------------------------
// 77-97: titles, meta, headings, URLs, links, images, fold, NAP, locations
// ---------------------------------------------------------------------------

// 77: title present, unique, 50-60 chars
checkers[77] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const groups = new Map();
  for (const p of site.indexablePages) {
    const t = p.doc.title ? collapseWs(p.doc.title.text).toLowerCase() : '';
    if (!t) continue;
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(site.norm(p.url));
  }
  const items = [];
  let lenSum = 0;
  let lenN = 0;
  for (const p of site.pages) {
    const title = p.doc.title;
    if (!title || !collapseWs(title.text)) {
      items.push(item(p.url, 'fail', `Missing <title> on ${shortPath(p.url)}`, 'no title tag'));
      continue;
    }
    const len = title.length || collapseWs(title.text).length;
    lenSum += len; lenN += 1;
    const dupes = groups.get(collapseWs(title.text).toLowerCase()) || [];
    if (dupes.length > 1) {
      items.push(item(p.url, 'fail', `Duplicate title "${collapseWs(title.text).slice(0, 60)}" shared by ${dupes.length} pages`, `duplicate on ${dupes.length} pages`));
    } else if (len < 50 || len > 60) {
      items.push(item(p.url, 'warn', `Title ${len} chars (target 50-60): "${collapseWs(title.text).slice(0, 70)}"`, `${len} chars`));
    } else {
      items.push(item(p.url, 'pass', `Title ${len} chars, unique.`));
    }
  }
  if (items.length) items[0].metrics = { avgTitleLength: lenN ? Math.round(lenSum / lenN) : 0 };
  return items;
};

// 78: keyword in first 40 title chars; city in location-page titles
checkers[78] = async (ctx) => {
  const site = getSite(ctx);
  const hasCat = site.categoryTokens.length > 0;
  const hasCity = Boolean(site.cityName);
  if (!hasCat && !hasCity) {
    return needsData('Provide business category and city (audit options → business) to verify keyword placement in titles. Cannot infer target keyword automatically.');
  }
  const targets = [...new Set([...(site.homepage ? [site.homepage] : []), ...site.moneyPages])];
  if (!targets.length) return na('No money pages identified to evaluate.');
  const items = [];
  for (const p of targets) {
    const title = p.doc.title ? collapseWs(p.doc.title.text) : '';
    if (!title) { items.push(item(p.url, 'fail', `No title on ${shortPath(p.url)} (see check 77).`)); continue; }
    const c = site.classOf(p);
    const first40 = title.slice(0, 40).toLowerCase();
    const kwOk = hasCat ? site.categoryTokens.some((t) => first40.includes(t)) : null;
    const cityOk = hasCity && c.isLocation ? title.toLowerCase().includes(site.cityName.toLowerCase()) : null;
    if (cityOk === false) {
      items.push(item(p.url, 'fail', `Location page title lacks city "${site.cityName}": "${title.slice(0, 60)}"`, 'city missing from title'));
    } else if (kwOk === false) {
      items.push(item(p.url, 'warn', `No category token (${sample(site.categoryTokens, 3)}) in first 40 title chars: "${title.slice(0, 50)}"`, 'keyword not in first 40 chars'));
    } else {
      items.push(item(p.url, 'pass', 'Keyword/city placement OK in title.'));
    }
  }
  return items;
};

// 80: meta description unique, 120-155 chars
checkers[80] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const groups = new Map();
  for (const p of site.indexablePages) {
    const t = p.doc.metaDescription ? collapseWs(p.doc.metaDescription.text).toLowerCase() : '';
    if (!t) continue;
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(1);
  }
  const items = [];
  for (const p of site.pages) {
    const md = p.doc.metaDescription;
    if (!md || !collapseWs(md.text)) {
      items.push(item(p.url, 'fail', `Missing meta description on ${shortPath(p.url)}`, 'missing'));
      continue;
    }
    const len = md.length || collapseWs(md.text).length;
    const n = (groups.get(collapseWs(md.text).toLowerCase()) || []).length;
    if (n > 1) items.push(item(p.url, 'fail', `Duplicate meta description shared by ${n} pages: "${collapseWs(md.text).slice(0, 60)}…"`, `duplicate on ${n} pages`));
    else if (len < 120 || len > 155) items.push(item(p.url, 'warn', `Meta description ${len} chars (target 120-155) on ${shortPath(p.url)}`, `${len} chars`));
    else items.push(item(p.url, 'pass', `Meta description ${len} chars, unique.`));
  }
  return items;
};

// 81: exactly one non-empty h1, distinct from title
checkers[81] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  return site.pages.map((p) => {
    const h1s = (p.doc.h1 || []).map((h) => collapseWs(h.text)).filter(Boolean);
    const title = p.doc.title ? collapseWs(p.doc.title.text) : '';
    if (h1s.length === 0) return item(p.url, 'fail', `No non-empty <h1> on ${shortPath(p.url)}`, 'h1 missing');
    if (h1s.length > 1) return item(p.url, 'fail', `${h1s.length} <h1> elements on ${shortPath(p.url)}: "${sample(h1s, 2, '" / "')}"`, `${h1s.length} h1s`);
    if (title && h1s[0].toLowerCase() === title.toLowerCase()) {
      return item(p.url, 'warn', `H1 identical to title ("${h1s[0].slice(0, 60)}") — differentiate them.`, 'h1 = title');
    }
    return item(p.url, 'pass', 'One h1, distinct from title.');
  });
};

// 82: no skipped heading levels
checkers[82] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  return site.pages.map((p) => {
    const hs = (p.doc.headings || []).filter((h) => collapseWs(h.text));
    const skips = [];
    let prev = null;
    for (const h of hs) {
      if (prev !== null && h.level > prev + 1) skips.push(`h${prev}→h${h.level}`);
      prev = h.level;
    }
    if (!hs.length) return item(p.url, 'warn', `No headings at all on ${shortPath(p.url)}`, 'no headings');
    if (skips.length) return item(p.url, 'warn', `Skipped heading level(s) on ${shortPath(p.url)}: ${sample(uniq(skips), 4)}`, sample(uniq(skips), 3));
    return item(p.url, 'pass', 'No skipped heading levels.');
  });
};

// 86: URL hygiene + consistent /service/city ordering
checkers[86] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  // orientation conflict: city as first segment vs city after another segment
  let cityFirst = [];
  let cityAfter = [];
  if (site.citySlug) {
    for (const p of site.pages) {
      const segs = segmentsOf(p.url);
      const idx = segs.findIndex((s) => s === site.citySlug || s.startsWith(site.citySlug + '-') || s.endsWith('-' + site.citySlug));
      if (idx === 0 && segs.length >= 2) cityFirst.push(p.url);
      else if (idx >= 1) cityAfter.push(p.url);
    }
  }
  const orderingConflict = cityFirst.length > 0 && cityAfter.length > 0;
  const items = [];
  for (const p of site.pages) {
    const raw = rawPathOf(p.url);
    const segs = segmentsOf(p.url);
    const problems = [];
    if (/[A-Z]/.test(raw)) problems.push('uppercase characters in path');
    if (raw.includes('_')) problems.push('underscores (use hyphens)');
    if (raw.includes('%20') || /\s/.test(raw)) problems.push('encoded spaces');
    if (segs.length > 5) problems.push(`${segs.length} path segments (max 5)`);
    if (p.url.length > 75) problems.push(`URL ${p.url.length} chars (max 75)`);
    if (/(^|\/)20\d{2}([/-])\d{1,2}(\/|$)/.test(raw) || /\/20\d{2}\//.test(raw)) problems.push('date pattern in URL');
    if (/(^|\/)\d{4,}(\/|$)/.test(raw) || /[?&](id|p|page_id|post)=\d+/i.test(p.url)) problems.push('numeric ID pattern');
    const inConflict = orderingConflict && (cityFirst.includes(p.url) || cityAfter.includes(p.url));
    if (inConflict) {
      items.push(item(p.url, 'fail', `Mixed URL ordering: both /${site.citySlug}/<service> and /<service>/${site.citySlug} patterns exist on this site (${cityFirst.length} city-first, ${cityAfter.length} service-first). Pick one.`, 'inconsistent service/city ordering'));
    } else if (problems.length) {
      items.push(item(p.url, 'warn', `URL hygiene on ${shortPath(p.url)}: ${problems.join('; ')}`, problems[0]));
    } else {
      items.push(item(p.url, 'pass', 'Clean URL.'));
    }
  }
  return items;
};

// 87: money pages need >=3 in-content internal inlinks
checkers[87] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.moneyPages.length) return na('No money pages (service/location/nav-linked) identified in the crawl.');
  const small = site.pages.length < 5;
  return site.moneyPages.map((p) => {
    const key = site.norm(p.url);
    const n = site.contentInlinks.has(key) ? site.contentInlinks.get(key).size : 0;
    if (n >= 3) return item(p.url, 'pass', `${n} in-content inlinks.`);
    const st = small ? 'warn' : 'fail';
    return item(p.url, st, `Money page ${shortPath(p.url)} has ${n} in-content internal inlink${n === 1 ? '' : 's'} (needs ≥3)${small ? ' — site is very small (' + site.pages.length + ' pages), treat as advisory' : ''}.`, `${n} content inlinks`);
  });
};

// 88: anchor concentration >60% one identical phrase per target
checkers[88] = async (ctx) => {
  const site = getSite(ctx);
  const items = [];
  const brand = site.business && site.business.name ? collapseWs(site.business.name).toLowerCase() : '';
  for (const p of site.moneyPages) {
    const key = site.norm(p.url);
    const list = (site.anchors.get(key) || []).map((a) => a.toLowerCase()).filter((a) => a !== brand);
    if (list.length < 5) continue;
    const counts = new Map();
    for (const a of list) counts.set(a, (counts.get(a) || 0) + 1);
    let top = '';
    let topN = 0;
    for (const [a, n] of counts) if (n > topN) { top = a; topN = n; }
    const share = Math.round((topN / list.length) * 100);
    if (share > 60) {
      items.push(item(p.url, 'warn', `${share}% of ${list.length} content anchors to ${shortPath(p.url)} are the identical phrase "${top.slice(0, 50)}" (max 60%).`, `${share}% "${top.slice(0, 40)}"`));
    } else {
      items.push(item(p.url, 'pass', `Top anchor share ${share}% over ${list.length} anchors.`));
    }
  }
  if (!items.length) return na('No money page received ≥5 in-content internal anchors; concentration not measurable.');
  return items;
};

// 89: no generic anchors on content links
checkers[89] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const GENERIC_RE = /^(click here|here|read more|learn more|more|see more|find out more|this page|this article|link|website|details|continue reading|view more)$/i;
  const URLISH_RE = /^(https?:\/\/|www\.)/i;
  return site.pages.map((p) => {
    const bad = [];
    for (const l of p.doc.links || []) {
      if (!l || l.position !== 'content' || !l.text) continue;
      const t = collapseWs(l.text);
      if (GENERIC_RE.test(t) || URLISH_RE.test(t)) bad.push(t.slice(0, 40));
      if (bad.length >= 10) break;
    }
    if (bad.length) return item(p.url, 'fail', `${bad.length}+ generic/raw-URL content anchors on ${shortPath(p.url)}: "${sample(uniq(bad), 4, '", "')}"`, sample(uniq(bad), 3));
    return item(p.url, 'pass', 'No generic content anchors.');
  });
};

// 90: homepage links to key pages in nav/body (revenue-page proxy)
checkers[90] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.homepage) return needsData('Homepage not found in crawl.');
  if (!site.moneyPages.length) return needsData('No money pages identified; provide GA4/revenue data to name the top 10 revenue pages. Proxy uses service/location/nav-linked pages.');
  const prominent = new Set();
  const footerOnly = new Set();
  for (const l of site.homepage.doc.links || []) {
    if (!l || !l.internal) continue;
    const to = site.norm(l.href);
    if (l.position === 'footer') footerOnly.add(to);
    else prominent.add(to);
  }
  const money = site.moneyPages.map((p) => site.norm(p.url));
  const covered = money.filter((m) => prominent.has(m));
  const onlyFooter = money.filter((m) => !prominent.has(m) && footerOnly.has(m));
  const missing = money.filter((m) => !prominent.has(m) && !footerOnly.has(m));
  const ratio = covered.length / money.length;
  const ev = `Homepage links ${covered.length}/${money.length} detected money pages in nav/body; ${onlyFooter.length} footer-only; ${missing.length} unlinked. (Proxy — true top-10 revenue pages need GA4 data.)`;
  const aff = [...onlyFooter, ...missing].slice(0, 50).map((u) => ({ url: u, note: onlyFooter.includes(u) ? 'footer-only link from homepage' : 'not linked from homepage' }));
  if (covered.length === 0) return res('fail', ev, aff, { moneyPages: money.length, coveredProminently: covered.length });
  if (ratio < 0.7) return res('warn', ev, aff, { moneyPages: money.length, coveredProminently: covered.length });
  return res('pass', ev, aff, { moneyPages: money.length, coveredProminently: covered.length });
};

// 91: breadcrumbs (HTML + BreadcrumbList schema) on subpages
checkers[91] = async (ctx) => {
  const site = getSite(ctx);
  const subs = site.pages.filter((p) => !(site.classOf(p).isHome));
  if (!subs.length) return na('Only the homepage was crawled.');
  return subs.map((p) => {
    const html = Boolean(p.doc.breadcrumbHtml);
    const schema = jsonLdNodes(p.doc).some((n) => hasType(n, /^BreadcrumbList$/));
    if (html && schema) return item(p.url, 'pass', 'HTML breadcrumb + BreadcrumbList schema.');
    if (!html && !schema) return item(p.url, 'fail', `No breadcrumb (HTML or BreadcrumbList schema) on ${shortPath(p.url)}`, 'no breadcrumb');
    return item(p.url, 'warn', `${shortPath(p.url)}: ${html ? 'HTML breadcrumb present but no BreadcrumbList schema' : 'BreadcrumbList schema present but no visible HTML breadcrumb'}.`, html ? 'schema missing' : 'HTML breadcrumb missing');
  });
};

// 92: meaningful images: alt present and <=125 chars
checkers[92] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const DECOR_RE = /(logo|icon|sprite|favicon|arrow|bullet|spacer|pixel|badge|divider)/i;
  return site.pages.map((p) => {
    let missing = 0;
    let long = 0;
    let meaningful = 0;
    for (const img of p.doc.images || []) {
      if (!img || !img.src || /^data:/i.test(img.src)) continue;
      const base = String(img.src).split('/').pop() || '';
      const w = parseInt(img.width, 10);
      const h = parseInt(img.height, 10);
      if (DECOR_RE.test(base) || (w > 0 && w <= 48 && h > 0 && h <= 48)) continue;
      meaningful += 1;
      if (img.alt === null) missing += 1;
      else if (String(img.alt).length > 125) long += 1;
    }
    if (!meaningful) return item(p.url, 'pass', 'No meaningful images.');
    if (missing) return item(p.url, 'fail', `${missing}/${meaningful} meaningful images missing alt attribute on ${shortPath(p.url)}${long ? `; ${long} alt >125 chars` : ''}.`, `${missing} missing alt`);
    if (long) return item(p.url, 'warn', `${long}/${meaningful} images have alt >125 chars on ${shortPath(p.url)}.`, `${long} overlong alt`);
    return item(p.url, 'pass', `All ${meaningful} meaningful images have alt ≤125 chars.`);
  });
};

// 93: descriptive hyphenated image filenames
checkers[93] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const CAMERA_RE = /^(dsc|dscn|dscf|img|image|photo|pic|screenshot|screen-shot|untitled|pxl|mvimg|whatsapp[ -]?image)[-_ ]?\d*/i;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  const HEX_RE = /^[0-9a-f]{16,}\.[a-z]+$/i;
  return site.pages.map((p) => {
    const offenders = [];
    for (const img of p.doc.images || []) {
      if (!img || !img.src || /^data:/i.test(img.src)) continue;
      let base = String(img.src).split('?')[0].split('/').pop() || '';
      try { base = decodeURIComponent(base); } catch { /* raw */ }
      const noExt = base.replace(/\.[a-z0-9]+$/i, '');
      if (CAMERA_RE.test(base) || UUID_RE.test(base) || HEX_RE.test(base) || /^\d{6,}$/.test(noExt) || (noExt.includes('_') && !noExt.includes('-'))) {
        offenders.push(base.slice(0, 50));
      }
      if (offenders.length >= 8) break;
    }
    if (offenders.length) return item(p.url, 'warn', `${offenders.length}+ non-descriptive image filenames on ${shortPath(p.url)}: ${sample(uniq(offenders), 4)}`, sample(uniq(offenders), 2));
    return item(p.url, 'pass', 'Image filenames look descriptive.');
  });
};

// 94: mobile fold — h1 + CTA present, no interstitial (heuristic)
checkers[94] = async (ctx) => {
  const site = getSite(ctx);
  const targets = uniq([...(site.homepage ? [site.homepage] : []), ...site.moneyPages]);
  if (!targets.length) return na('No money pages to evaluate.');
  const OVERLAY_RE = /(popup|pop-up|modal|interstitial|lightbox|optinmonster|sumome|sumo\.com|poptin|privy|justuno|newsletter-?popup|exit-?intent)/i;
  return targets.map((p) => {
    const fold = p.doc.fold || {};
    const overlayHits = [];
    for (const s of p.doc.scripts || []) if (s && s.src && OVERLAY_RE.test(s.src)) overlayHits.push(String(s.src).split('/')[2] || s.src);
    for (const s of p.doc.stylesheets || []) if (s && s.href && OVERLAY_RE.test(s.href)) overlayHits.push(String(s.href).split('/')[2] || s.href);
    const misses = [];
    if (!fold.h1Present) misses.push('H1 not in first ~40% of markup');
    if (!fold.ctaPresent) misses.push('no CTA (tel/button/form/WhatsApp) near the top');
    if (misses.length || overlayHits.length) {
      const parts = [...misses];
      if (overlayHits.length) parts.push(`overlay/popup assets detected (${sample(uniq(overlayHits), 2)}) — verify no interstitial covers the fold`);
      return item(p.url, 'warn', `${shortPath(p.url)}: ${parts.join('; ')}. (Markup-order heuristic; confirm on a 390×844 viewport.)`, parts[0]);
    }
    return item(p.url, 'pass', 'H1 + CTA present in fold heuristic; no overlay scripts detected.');
  });
};

// 95: NAP as crawlable footer text on all pages, matching declared business
checkers[95] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const biz = site.business;
  return site.pages.map((p) => {
    const nap = p.doc.napCandidates || { phones: [], addressesText: [] };
    const phones = nap.phones || [];
    const addrs = nap.addressesText || [];
    if (!phones.length && !addrs.length) {
      return item(p.url, 'fail', `No crawlable NAP text on ${shortPath(p.url)} (no phone or address text found — an image-only NAP fails this check).`, 'no NAP text');
    }
    if (!addrs.length) return item(p.url, 'fail', `Phone text found but no address text on ${shortPath(p.url)}.`, 'address text missing');
    if (!phones.length) return item(p.url, 'fail', `Address text found but no phone text on ${shortPath(p.url)}.`, 'phone text missing');
    if (biz && biz.phone && !phones.some((ph) => samePhone(ph, biz.phone))) {
      return item(p.url, 'fail', `Phone on ${shortPath(p.url)} (${sample(phones, 2)}) does not match declared GBP phone ${biz.phone}.`, 'phone ≠ declared NAP');
    }
    if (biz && biz.address && !addressMatches(biz.address, addrs)) {
      return item(p.url, 'fail', `Address on ${shortPath(p.url)} ("${sample(addrs, 1)}") does not match declared GBP address "${collapseWs(biz.address).slice(0, 60)}".`, 'address ≠ declared NAP');
    }
    const note = biz && (biz.phone || biz.address) ? 'matches declared NAP' : 'NAP present (declare business NAP in options for byte-compare)';
    return item(p.url, 'pass', `NAP text present on ${shortPath(p.url)} (${note}).`);
  });
};

// 96: Google Maps embed + tel: link on location/contact pages
checkers[96] = async (ctx) => {
  const site = getSite(ctx);
  const targets = uniq([...site.locationPages, ...site.contactPages]);
  if (!targets.length) return na('No location or contact pages identified in the crawl.');
  return targets.map((p) => {
    const hasMap = (p.doc.iframes || []).some((f) => f && f.isGoogleMap);
    const hasTel = (p.doc.telLinks || []).length > 0;
    if (!hasMap) return item(p.url, 'fail', `No Google Maps iframe embed on ${shortPath(p.url)}${hasTel ? '' : ' (and no tel: link)'}.`, 'map embed missing');
    if (!hasTel) return item(p.url, 'warn', `Map embed present but no tel: link on ${shortPath(p.url)}.`, 'tel: link missing');
    return item(p.url, 'pass', 'Google Maps embed + tel: link present.');
  });
};

// 97: location-page uniqueness via 5-gram shingle Jaccard
checkers[97] = async (ctx) => {
  const site = getSite(ctx);
  const locs = site.locationPages.filter((p) => (p.doc.wordCount || 0) >= 50);
  if (locs.length < 2) return na(`Fewer than 2 substantive location pages found (${site.locationPages.length} location pages).`);
  const capped = locs.slice(0, 30);
  const sets = capped.map((p) => shingleSet(p.doc.text, 5));
  const worst = new Map(); // idx -> {sim, other}
  for (let i = 0; i < capped.length; i++) {
    for (let j = i + 1; j < capped.length; j++) {
      const sim = jaccard(sets[i], sets[j]);
      if (!worst.has(i) || sim > worst.get(i).sim) worst.set(i, { sim, other: capped[j].url });
      if (!worst.has(j) || sim > worst.get(j).sim) worst.set(j, { sim, other: capped[i].url });
    }
  }
  return capped.map((p, i) => {
    const w = worst.get(i) || { sim: 0, other: '' };
    const pct = Math.round(w.sim * 100);
    if (w.sim > 0.4) return item(p.url, 'fail', `${shortPath(p.url)} is ${pct}% shingle-similar to ${shortPath(w.other)} (>40% duplicate — needs ≥60% unique body text).`, `${pct}% similar to ${shortPath(w.other)}`);
    return item(p.url, 'pass', `Max similarity to another location page: ${pct}%.`);
  });
};

// ---------------------------------------------------------------------------
// 103-114: content quality signals
// ---------------------------------------------------------------------------

// 103: information-gain signals (heuristic, warn-level)
checkers[103] = async (ctx) => {
  const site = getSite(ctx);
  const contentPages = site.pages.filter((p) => {
    const c = site.classOf(p);
    return (c.isService || c.isLocation || c.isArticle) && (p.doc.wordCount || 0) >= 300;
  });
  if (!contentPages.length) return needsData('No substantive content pages (≥300 words) to evaluate. Full check requires comparing against the live top-10 SERP.');
  const lacking = [];
  for (const p of contentPages) {
    const signals = [];
    if ((p.doc.tables || []).length) signals.push('tables');
    const numbery = (String(p.doc.text || '').match(/\b\d+(\.\d+)?%|\b\d{2,}\b/g) || []).length;
    if (numbery >= 8) signals.push(`${numbery} numeric data points`);
    const descriptiveImgs = (p.doc.images || []).filter((i) => i && i.src && /-/.test(String(i.src).split('/').pop() || '') && !/^data:/i.test(i.src)).length;
    if (descriptiveImgs >= 2) signals.push('descriptively-named images (original photography proxy)');
    if (/calculator|estimator|estimate|quiz|checker|interactive/i.test(p.doc.text || '') && (p.doc.forms || []).length) signals.push('calculator/tool tokens + form');
    if (!signals.length) lacking.push({ url: p.url, note: 'no tables, data points, original-image or tool signals' });
  }
  const ev = `${contentPages.length - lacking.length}/${contentPages.length} content pages show information-gain signals (tables, numeric data, original imagery, interactive tools). Heuristic — true information gain requires comparing against the current top 10.`;
  if (lacking.length > contentPages.length / 2) return res('warn', ev + ` ${lacking.length} pages show none.`, lacking, { contentPages: contentPages.length, lackingSignals: lacking.length });
  return res('pass', ev, lacking, { contentPages: contentPages.length, lackingSignals: lacking.length });
};

// 104: articles name a real author linked to an author page
checkers[104] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.articles.length) return na('No article/blog pages detected in the crawl.');
  const AUTHOR_LINK_RE = /\/(author|authors|team|people|staff|about)\/[a-z0-9-]+/i;
  return site.articles.map((p) => {
    let author = '';
    for (const n of jsonLdNodes(p.doc)) {
      if (hasType(n, /^(Article|BlogPosting|NewsArticle|TechArticle)$/) && n.author) {
        author = nodeName(n.author);
        if (author) break;
      }
    }
    if (!author) {
      const m = String(p.doc.text || '').slice(0, 3000).match(/\bby\s+([A-Z][A-Za-z'’.-]+(?:\s+[A-Z][A-Za-z'’.-]+){1,3})/);
      if (m) author = m[1];
    }
    const authorLink = (p.doc.links || []).find((l) => l && l.internal && (AUTHOR_LINK_RE.test(l.href) || (author && collapseWs(l.text).toLowerCase() === author.toLowerCase())));
    if (author && authorLink) return item(p.url, 'pass', `Author "${author}" with link to ${shortPath(authorLink.href)}.`);
    if (author) return item(p.url, 'warn', `Author "${author}" named on ${shortPath(p.url)} but no link to an author page found.`, 'author not linked to author page');
    return item(p.url, 'fail', `No named author found on article ${shortPath(p.url)} (no schema author, no visible byline).`, 'no author');
  });
};

// 105: About + Contact pages exist, indexable, footer-linked; Contact has NAP
checkers[105] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const about = site.aboutPages[0] || null;
  const contact = site.contactPages[0] || null;
  const problems = [];
  const aff = [];
  if (!about) problems.push('no About page found in crawl');
  if (!contact) problems.push('no Contact page found in crawl');
  const footerLinked = (p) => p && site.footerTargets.has(site.norm(p.url));
  const indexable = (p) => p && !(p.doc.metaRobots && p.doc.metaRobots.noindex) && (!p.status || (p.status >= 200 && p.status < 300));
  for (const [label, p] of [['About', about], ['Contact', contact]]) {
    if (!p) continue;
    if (!indexable(p)) { problems.push(`${label} page is noindexed or non-200`); aff.push({ url: p.url, note: 'not indexable' }); }
    if (!footerLinked(p)) { problems.push(`${label} page not linked from the footer`); aff.push({ url: p.url, note: 'not footer-linked' }); }
  }
  let contactNap = true;
  if (contact) {
    const nap = contact.doc.napCandidates || { phones: [], addressesText: [] };
    const hasPhone = (nap.phones || []).length > 0 || (contact.doc.telLinks || []).length > 0;
    const hasAddr = (nap.addressesText || []).length > 0;
    if (!hasPhone || !hasAddr) {
      contactNap = false;
      problems.push(`Contact page missing ${!hasAddr ? 'physical address' : ''}${!hasAddr && !hasPhone ? ' and ' : ''}${!hasPhone ? 'phone' : ''} as text`);
      aff.push({ url: contact.url, note: 'contact NAP incomplete' });
    }
  }
  const editorial = site.pages.find((p) => /(^|\/)(editorial|editorial-policy|editorial-guidelines|standards)(\/|$)/.test(pathOf(p.url)));
  if (!about || !contact) return res('fail', `Missing trust pages: ${problems.join('; ')}.`, aff);
  if (problems.length) return res('warn', `About + Contact exist but: ${problems.join('; ')}.${editorial ? '' : ' No editorial-policy page found (recommended for publishers).'}`, aff);
  return res('pass', `About (${shortPath(about.url)}) and Contact (${shortPath(contact.url)}) exist, indexable, footer-linked; Contact carries address + phone.${editorial ? ` Editorial policy at ${shortPath(editorial.url)}.` : ''}`, [], { contactNapComplete: contactNap });
};

// 106: "Reviewed by" line on YMYL-ish pages
checkers[106] = async (ctx) => {
  const site = getSite(ctx);
  const YMYL_RE = /(medical|health|clinic|dental|dentist|doctor|treatment|therapy|surgery|pharma|legal|law|attorney|lawyer|visa|immigration|finance|financial|loan|mortgage|insurance|tax|invest|pension|accounting)/i;
  const targets = site.pages.filter((p) => {
    const c = site.classOf(p);
    if (!(c.isMoney || c.isArticle)) return false;
    const t = (p.doc.title ? p.doc.title.text : '') + ' ' + pathOf(p.url);
    return YMYL_RE.test(t);
  });
  if (!targets.length) return na('No YMYL-pattern pages (health/legal/finance tokens) detected.');
  return targets.map((p) => {
    const reviewed = /(reviewed by|medically reviewed|clinically reviewed|fact.?checked)/i.test(p.doc.text || '');
    if (reviewed) return item(p.url, 'pass', 'Visible "Reviewed by" line present.');
    return item(p.url, 'warn', `YMYL-pattern page ${shortPath(p.url)} has no visible "Reviewed by / on [date]" line with a credentialed reviewer.`, 'no reviewer line');
  });
};

// 107: schema dates match visible dates
checkers[107] = async (ctx) => {
  const site = getSite(ctx);
  const items = [];
  for (const p of site.pages) {
    const schemaDates = new Set();
    for (const n of jsonLdNodes(p.doc)) {
      for (const k of ['datePublished', 'dateModified']) {
        const d = isoDay(n[k]);
        if (d) schemaDates.add(d);
      }
    }
    if (!schemaDates.size) continue;
    const visible = visibleDates(p.doc.text);
    if (!visible.size) {
      items.push(item(p.url, 'warn', `Schema dates (${sample([...schemaDates], 2)}) on ${shortPath(p.url)} but no visible date text found on the page.`, 'schema dates not visible'));
      continue;
    }
    const overlap = [...schemaDates].some((d) => visible.has(d));
    if (!overlap) items.push(item(p.url, 'warn', `Schema dates ${sample([...schemaDates], 2)} do not match any visible date (${sample([...visible], 3)}) on ${shortPath(p.url)}.`, 'schema/visible date mismatch'));
    else items.push(item(p.url, 'pass', 'Schema dates match visible dates.'));
  }
  if (!items.length) return na('No pages carry datePublished/dateModified in JSON-LD.');
  return items;
};

// 108: snippet-format answer in the first 300 words (heuristic)
checkers[108] = async (ctx) => {
  const site = getSite(ctx);
  const targets = site.pages.filter((p) => {
    const c = site.classOf(p);
    return (c.isArticle || c.isService) && (p.doc.wordCount || 0) >= 300;
  });
  if (!targets.length) return na('No substantive article/service pages to evaluate.');
  return targets.map((p) => {
    let budget = 300;
    let snippetPara = null;
    for (const para of p.doc.paragraphs || []) {
      const w = wordsOf(para).length;
      if (w >= 40 && w <= 60) { snippetPara = para; break; }
      budget -= w;
      if (budget <= 0) break;
    }
    const tableEarly = (p.doc.tables || []).length > 0;
    if (snippetPara || tableEarly) return item(p.url, 'pass', snippetPara ? `40-60 word answer paragraph in first 300 words ("${snippetPara.slice(0, 60)}…").` : 'Table present (snippet-format candidate).');
    return item(p.url, 'warn', `No 40-60 word answer paragraph in the first 300 words and no table on ${shortPath(p.url)}. (Cannot verify against the incumbent snippet format — needs SERP data.)`, 'no snippet-format block');
  });
};

// 109: question-form H2/H3s with concise immediate answers (heuristic)
checkers[109] = async (ctx) => {
  const site = getSite(ctx);
  const items = [];
  for (const p of site.pages) {
    const qa = (p.doc.headingAnswers || []).filter((h) => QUESTION_HEADING_RE.test(collapseWs(h.heading)));
    if (!qa.length) continue;
    const slow = qa.filter((h) => (h.wordsToFirstText || 0) > 25 || !collapseWs(h.firstWords));
    if (slow.length > qa.length / 2) {
      items.push(item(p.url, 'warn', `${slow.length}/${qa.length} question headings on ${shortPath(p.url)} lack an immediate concise answer (e.g. "${collapseWs(slow[0].heading).slice(0, 60)}").`, `${slow.length}/${qa.length} answers delayed`));
    } else {
      items.push(item(p.url, 'pass', `${qa.length - slow.length}/${qa.length} question headings answered immediately.`));
    }
  }
  if (!items.length) return needsData('No question-form H2/H3 headings found anywhere — PAA questions cannot be matched. Add question headings mirroring People-Also-Ask queries (needs SERP data to pick them).');
  return items;
};

// 110: FAQ content visible as text
checkers[110] = async (ctx) => {
  const site = getSite(ctx);
  const faqPages = site.pages.filter((p) => {
    const hs = (p.doc.headings || []).map((h) => collapseWs(h.text));
    const faqHeading = hs.some((t) => /\bfaq|frequently asked/i.test(t)) || /(^|\/)faqs?(\/|$)/.test(pathOf(p.url));
    const questions = hs.filter((t) => QUESTION_HEADING_RE.test(t)).length;
    return faqHeading || questions >= 3;
  });
  if (!faqPages.length) {
    return res('warn', 'No FAQ content detected on any crawled page. Keep visible Q&A text for users and LLM extraction (FAQ rich results were removed May 2026 — do not add FAQPage schema for rich results).');
  }
  const broken = [];
  for (const p of faqPages) {
    const qa = (p.doc.headingAnswers || []).filter((h) => QUESTION_HEADING_RE.test(collapseWs(h.heading)));
    const empty = qa.filter((h) => !collapseWs(h.firstWords));
    if (qa.length && empty.length > qa.length / 2) broken.push({ url: p.url, note: `${empty.length}/${qa.length} answers have no server-rendered text` });
  }
  if (broken.length) return res('warn', `FAQ content found on ${faqPages.length} page(s) but answers are not server-rendered text on ${broken.length} (likely JS-injected accordions). Ensure answers are crawlable HTML.`, broken);
  return res('pass', `Visible FAQ/Q&A text found on ${faqPages.length} page(s): ${sample(faqPages.map((p) => shortPath(p.url)), 3)}. No FAQ rich results expected (removed May 2026).`, []);
};

// 113: word-count stats (informational)
checkers[113] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const counts = site.pages.map((p) => p.doc.wordCount || 0).sort((a, b) => a - b);
  const sum = counts.reduce((a, b) => a + b, 0);
  const median = counts[Math.floor(counts.length / 2)];
  const thin = site.pages.filter((p) => (p.doc.wordCount || 0) < 300);
  return res(
    'pass',
    `Word-count diagnostic (not a target): median ${median}, avg ${Math.round(sum / counts.length)}, range ${counts[0]}-${counts[counts.length - 1]} across ${counts.length} pages; ${thin.length} pages under 300 words. Compare against top-10 medians per query for coverage gaps — do not pad.`,
    thin.slice(0, 50).map((p) => ({ url: p.url, note: `${p.doc.wordCount || 0} words` })),
    { medianWordCount: median, avgWordCount: Math.round(sum / counts.length), minWordCount: counts[0], maxWordCount: counts[counts.length - 1], pagesUnder300: thin.length }
  );
};

// 114: local proof on service-area/location pages
checkers[114] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.cityName) return needsData('Provide business city in audit options to evaluate local proof on service-area pages.');
  if (!site.locationPages.length) return na('No location/service-area pages identified.');
  return site.locationPages.map((p) => {
    const text = String(p.doc.text || '');
    const signals = [];
    const cityMentions = (text.toLowerCase().match(new RegExp(site.cityName.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
    if (cityMentions >= 2) signals.push(`city named ${cityMentions}×`);
    if (/(testimonial|customer|client)s?\b.{0,80}(said|says|told|review)|["“][^"”]{30,200}["”]/is.test(text)) signals.push('testimonial/quote');
    if (/licen[cs]e (no|number|#)|cr no|commercial registration|permit no|municipality/i.test(text)) signals.push('licence/registration number');
    if (/(project|installation|job)s? (in|at|near|completed)/i.test(text)) signals.push('named project');
    if (NAME_RE.test(text) && /neighbourhood|neighborhood|district|area|block|road|street|avenue|highway/i.test(text)) signals.push('neighborhood/landmark references');
    if (signals.length >= 2) return item(p.url, 'pass', `Local proof: ${signals.join(', ')}.`);
    return item(p.url, 'warn', `Thin local proof on ${shortPath(p.url)}: ${signals.length ? 'only ' + signals.join(', ') : 'no neighborhoods, landmarks, testimonials, projects or licence numbers detected'}. Add verifiable local evidence.`, signals.length ? signals.join(', ') : 'no local proof signals');
  });
};

// ---------------------------------------------------------------------------
// 570-576: DNI / call-tracking NAP safety; 583-592: form + mobile CRO
// ---------------------------------------------------------------------------

// 570: server-rendered HTML keeps one consistent real number across
// schema telephone, tel: hrefs and visible text (DNI must be JS-only)
checkers[570] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const inv = phoneInventory(site);
  const declared = site.business && site.business.phone ? site.business.phone : null;
  const sources = [
    ['JSON-LD telephone', inv.schemaPhones],
    ['tel: links', inv.telPhones],
    ['visible text', inv.textPhones],
  ].filter(([, m]) => m.size > 0);
  if (sources.length < 2) {
    return needsData(`Only ${sources.length ? sources[0][0] : 'no source'} exposes a phone number in server-rendered HTML (${sources.length ? describePhones(sources[0][1]) : 'none found'}). Cannot cross-verify DNI safety; view-source: on key pages and compare with the tracking platform.`);
  }
  const mismatches = [];
  const aff = [];
  for (let i = 0; i < sources.length; i++) {
    for (let j = i + 1; j < sources.length; j++) {
      const [nameA, a] = sources[i];
      const [nameB, b] = sources[j];
      if (digitsSetMatch(a, b).length === 0) {
        mismatches.push(`${nameA} (${describePhones(a, 3)}) shares no number with ${nameB} (${describePhones(b, 3)})`);
      }
    }
  }
  if (declared) {
    for (const [name, m] of sources) {
      if (![...m.keys()].some((d) => samePhone(d, declared))) {
        mismatches.push(`${name} (${describePhones(m, 3)}) does not include declared GBP phone ${declared}`);
        for (const v of m.values()) for (const u of v.urls) { if (aff.length < 50) aff.push({ url: u, note: `${name} phone differs from GBP` }); }
      }
    }
  }
  const metrics = { schemaPhones: inv.schemaPhones.size, telHrefPhones: inv.telPhones.size, textPhones: inv.textPhones.size };
  if (mismatches.length) return res('fail', `Server-rendered phone numbers disagree — if DNI is server-side it is corrupting NAP. ${mismatches.join('; ')}. Verify with view-source:, not DevTools.`, aff, metrics);
  return res('pass', `Server-rendered HTML is phone-consistent across ${sources.map(([n]) => n).join(', ')} (${describePhones(sources[0][1], 3)}${declared ? `; matches declared ${declared}` : ''}). Any DNI in use is safely client-side for these sources.`, [], metrics);
};

// 571: LocalBusiness JSON-LD telephone is the real number
checkers[571] = async (ctx) => {
  const site = getSite(ctx);
  const declared = site.business && site.business.phone ? site.business.phone : null;
  const items = [];
  for (const p of site.pages) {
    const tels = [];
    for (const n of jsonLdNodes(p.doc)) {
      if (!hasType(n, BUSINESS_TYPE_RE)) continue;
      for (const t of [].concat(n.telephone || [])) if (typeof t === 'string' && phoneDigits(t).length >= 7) tels.push(t);
    }
    if (!tels.length) continue;
    if (declared) {
      const bad = tels.filter((t) => !samePhone(t, declared));
      if (bad.length) { items.push(item(p.url, 'fail', `JSON-LD telephone ${sample(bad, 2)} on ${shortPath(p.url)} ≠ declared real number ${declared} — a DNI pool number in schema poisons NAP.`, 'schema phone ≠ declared')); continue; }
      items.push(item(p.url, 'pass', `JSON-LD telephone matches declared ${declared}.`));
    } else {
      const pageTel = (p.doc.telLinks || []).concat((p.doc.napCandidates && p.doc.napCandidates.phones) || []);
      const agrees = tels.some((t) => pageTel.some((x) => samePhone(t, x)));
      if (pageTel.length && !agrees) { items.push(item(p.url, 'fail', `JSON-LD telephone ${sample(tels, 2)} on ${shortPath(p.url)} matches no tel:/text phone on the page (${sample(pageTel, 2)}).`, 'schema phone unmatched on page')); continue; }
      items.push(item(p.url, 'pass', `JSON-LD telephone ${sample(tels, 1)} consistent with on-page phones. (Declare the GBP number in options for a strict compare.)`));
    }
  }
  if (!items.length) return needsData('No LocalBusiness/Organization JSON-LD with a telephone found on any page (schema coverage is checked separately).');
  return items;
};

// 572: footer/contact NAP consistent in raw HTML (excluded from DNI swap)
checkers[572] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const declared = site.business && site.business.phone ? site.business.phone : null;
  const perPage = [];
  for (const p of site.pages) {
    const phones = (p.doc.napCandidates && p.doc.napCandidates.phones) || [];
    if (phones.length) perPage.push({ url: p.url, phones });
  }
  if (!perPage.length) return needsData('No visible phone text found on any page; NAP text presence is checked at 95/718.');
  const ref = declared || perPage[0].phones[0];
  const off = perPage.filter((e) => !e.phones.some((ph) => samePhone(ph, ref)));
  if (off.length) {
    return res('fail', `Visible phone text is inconsistent in server-rendered HTML: ${off.length}/${perPage.length} pages show numbers not matching ${declared ? 'declared GBP phone ' + declared : ref} (e.g. ${sample(off[0].phones, 2)}). If a DNI pool renders server-side, exclude footer/contact NAP from the swap selector.`, off.slice(0, 50).map((e) => ({ url: e.url, note: sample(e.phones, 2) })), { pagesWithPhones: perPage.length, inconsistent: off.length });
  }
  return res('pass', `Footer/visible phone text is byte-consistent across ${perPage.length} pages (${sample(perPage[0].phones, 1)}${declared ? ', matches declared ' + declared : ''}) in raw HTML. Confirm the client-side DNI selector excludes footer and contact-page NAP.`, [], { pagesWithPhones: perPage.length });
};

// 573/574/576: not automatable — enrich needs_data with the phones we found
function phoneNeedsData(site, lead) {
  const inv = phoneInventory(site);
  const all = new Map([...inv.textPhones, ...inv.telPhones, ...inv.schemaPhones]);
  const found = all.size ? `Phone numbers observed in server HTML: ${describePhones(all, 8)}.` : 'No phone numbers observed in server HTML.';
  return needsData(`${lead} ${found}`);
}
checkers[573] = async (ctx) => phoneNeedsData(getSite(ctx), 'Requires your GBP configuration and call-platform setup: confirm the GBP primary/additional number strategy and its suspension risk for your vertical.');
checkers[574] = async (ctx) => phoneNeedsData(getSite(ctx), 'Requires citation/directory data (Apple Business, Bing Places, aggregators): verify none carry a tracking number — real number only.');
checkers[576] = async (ctx) => phoneNeedsData(getSite(ctx), 'Requires call-platform data: verify DNI pool size ≥1.5× peak concurrent sessions and session timeout ≥30 min (24h for high-consideration).');

// 575: toll-free numbers in visible phones (NANP)
checkers[575] = async (ctx) => {
  const site = getSite(ctx);
  const inv = phoneInventory(site);
  const all = new Map([...inv.textPhones, ...inv.telPhones, ...inv.schemaPhones]);
  if (!all.size) return needsData('No phone numbers found in server HTML to classify.');
  const TOLLFREE = new Set(['800', '888', '877', '866', '855', '844', '833']);
  const tollFree = [];
  for (const [d, v] of all) {
    let n = d;
    if (n.length === 11 && n.startsWith('1')) n = n.slice(1);
    if (n.length === 10 && TOLLFREE.has(n.slice(0, 3))) tollFree.push(v.display);
  }
  if (tollFree.length) {
    return res('warn', `Toll-free number(s) visible on the site: ${sample(tollFree, 4)}. Toll-free weakens the local signal and depresses answer rates — use the local area code.`, [], { tollFreeNumbers: tollFree.length });
  }
  return res('pass', `No NANP toll-free (800/888/877/866/855/844/833) numbers among ${all.size} visible phone number(s): ${describePhones(all, 4)}.`, [], { phonesSeen: all.size });
};

// 583: <=4 required fields on lead forms
checkers[583] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.formPages.length) return na('No lead forms found in the crawl.');
  return site.formPages.map((p) => {
    let worst = 0;
    let worstNames = [];
    for (const f of leadFormsOf(p.doc)) {
      const req = countableFields(f).filter((fl) => fl.required);
      if (req.length > worst) { worst = req.length; worstNames = req.map((fl) => fl.name || fl.type); }
    }
    if (worst > 4) return item(p.url, 'fail', `Lead form on ${shortPath(p.url)} requires ${worst} fields (max 4): ${sample(worstNames, 6)}. Cut to name, phone, service, ZIP.`, `${worst} required fields`);
    return item(p.url, 'pass', `Max ${worst} required fields.`);
  });
};

// 584: no reCAPTCHA v2 on lead forms
checkers[584] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.formPages.length) return na('No lead forms found in the crawl.');
  return site.formPages.map((p) => {
    const v2 = (p.doc.forms || []).some((f) => f && f.hasRecaptchaV2);
    if (v2) return item(p.url, 'fail', `reCAPTCHA v2 widget on a form at ${shortPath(p.url)} — image challenges cost 10-30% of mobile completions. Use reCAPTCHA v3 (threshold 0.5) or Turnstile.`, 'reCAPTCHA v2 present');
    return item(p.url, 'pass', 'No reCAPTCHA v2 widget on forms.');
  });
};

// 592: mobile conversion path (viewport, early tel:, tel input attributes)
checkers[592] = async (ctx) => {
  const site = getSite(ctx);
  const targets = uniq([...(site.homepage ? [site.homepage] : []), ...site.moneyPages, ...site.formPages]);
  if (!targets.length) return na('No money/form pages to evaluate.');
  return targets.map((p) => {
    if (!p.doc.hasViewportMeta) return item(p.url, 'fail', `No viewport meta on ${shortPath(p.url)} — the page is not mobile-rendered.`, 'viewport meta missing');
    const warns = [];
    if (!(p.doc.fold && p.doc.fold.telPresent)) {
      warns.push((p.doc.telLinks || []).length ? 'tel: link exists but not in the header/fold region' : 'no tel: link at all');
    }
    const telFields = [];
    for (const f of p.doc.forms || []) {
      for (const fl of countableFields(f)) {
        if (String(fl.type).toLowerCase() === 'tel' || /phone|mobile/i.test(String(fl.name || ''))) telFields.push(fl);
      }
    }
    if (telFields.length && !telFields.some((fl) => String(fl.type).toLowerCase() === 'tel' || fl.inputmode === 'tel' || /tel/.test(String(fl.autocomplete || '')))) {
      warns.push('phone input lacks type="tel"/inputmode="tel"/autocomplete="tel"');
    }
    if (warns.length) return item(p.url, 'warn', `${shortPath(p.url)}: ${warns.join('; ')}. (Tap-target size and thumb-scroll depth need a rendered viewport.)`, warns[0]);
    return item(p.url, 'pass', 'Viewport meta, early tel: link and tel-input attributes present.');
  });
};

// ---------------------------------------------------------------------------
// 649, 668: PR surface + entity sameAs inventory
// ---------------------------------------------------------------------------

// 649: /press/ newsroom with a reachable press contact
checkers[649] = async (ctx) => {
  const site = getSite(ctx);
  const press = site.pages.filter((p) => PRESS_RE.test(pathOf(p.url)));
  if (!press.length) return res('warn', 'No /press/ or /newsroom/ page found in the crawl. Journalists check this before writing about you — publish dated releases, a logo pack, founder headshots with usage rights, boilerplate and a named press contact.');
  const p = press[0];
  const hasEmail = (p.doc.mailtoLinks || []).length > 0;
  const hasPhone = (p.doc.telLinks || []).length > 0 || ((p.doc.napCandidates && p.doc.napCandidates.phones) || []).length > 0;
  const hasName = NAME_RE.test(String(p.doc.text || '').slice(0, 8000));
  if (hasEmail && hasPhone) return res('pass', `Newsroom at ${shortPath(p.url)} with email + phone contact${hasName ? ' and a named person' : ''}. (Logo pack / headshot usage rights need manual review.)`, [{ url: p.url, note: 'newsroom' }]);
  return res('warn', `Newsroom exists at ${shortPath(p.url)} but is missing a direct press contact (${hasEmail ? '' : 'no email link'}${!hasEmail && !hasPhone ? ', ' : ''}${hasPhone ? '' : 'no phone'}). Add a named contact with direct email and phone.`, [{ url: p.url, note: 'press contact incomplete' }]);
};

// 668: sameAs profile inventory + liveness probe
checkers[668] = async (ctx) => {
  const site = getSite(ctx);
  const sameAs = new Map(); // normalized -> original
  for (const p of site.pages) {
    for (const n of jsonLdNodes(p.doc)) {
      if (!hasType(n, /(Organization|LocalBusiness)/) && !hasType(n, BUSINESS_TYPE_RE)) continue;
      for (const u of [].concat(n.sameAs || [])) {
        if (typeof u !== 'string' || !/^https?:\/\//i.test(u)) continue;
        const key = u.toLowerCase().replace(/\/+$/, '');
        if (!sameAs.has(key)) sameAs.set(key, u);
      }
    }
  }
  const dupCount = [...sameAs.keys()].length;
  if (!sameAs.size) {
    return res('warn', 'No Organization/LocalBusiness sameAs URLs declared in JSON-LD anywhere on the site — the entity has no machine-readable profile graph. Build the full profile spreadsheet (GBP, LinkedIn, X, Facebook, Instagram, YouTube, Crunchbase, Wikidata, directories) and add them to sameAs.');
  }
  const urls = [...sameAs.values()].slice(0, 15);
  const results = await Promise.all(urls.map(async (u) => {
    try {
      const r = await fetchUrl(u, { timeoutMs: 10000, maxBytes: 200000 });
      return { url: u, status: r && typeof r.status === 'number' ? r.status : 0, error: r ? r.error : 'no response' };
    } catch (e) {
      return { url: u, status: 0, error: e && e.message ? e.message : String(e) };
    }
  }));
  const dead = results.filter((r) => r.status === 404 || r.status === 410 || (r.status === 0 && r.error));
  const blocked = results.filter((r) => !dead.includes(r) && (r.status >= 400 || r.status === 999));
  const hosts = urls.map((u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } });
  const MAJORS = [['Facebook', /facebook\.com/], ['Instagram', /instagram\.com/], ['LinkedIn', /linkedin\.com/], ['X/Twitter', /(twitter|x)\.com/], ['YouTube', /youtube\.com/]];
  const missingMajors = MAJORS.filter(([, re]) => !hosts.some((h) => re.test(h))).map(([n]) => n);
  const aff = dead.map((r) => ({ url: r.url, note: r.error ? `unreachable: ${r.error}` : `HTTP ${r.status}` }));
  const metrics = { sameAsDeclared: sameAs.size, probed: urls.length, dead: dead.length, blockedOrUnverifiable: blocked.length, missingMajorPlatforms: missingMajors.length };
  const invBits = [];
  if (blocked.length) invBits.push(`${blocked.length} bot-blocked (verify manually: ${sample(blocked.map((b) => b.url), 2)})`);
  if (missingMajors.length) invBits.push(`missing major platforms: ${missingMajors.join(', ')}`);
  if (sameAs.size > 15) invBits.push(`only first 15 of ${sameAs.size} probed`);
  if (dead.length) {
    return res('fail', `${dead.length}/${urls.length} sameAs profile URLs are dead: ${sample(dead.map((d) => d.url), 3)}.${invBits.length ? ' ' + invBits.join('; ') + '.' : ''} Name-string/logo/description consistency across profiles still needs manual review.`, aff, metrics);
  }
  if (missingMajors.length) {
    return res('warn', `${urls.length} sameAs profiles live, but no ${missingMajors.join('/')} profile is declared.${invBits.length ? ' ' + invBits.join('; ') + '.' : ''} A 100% name-string match audit across profiles remains manual.`, [], metrics);
  }
  return res('pass', `All ${urls.length} declared sameAs profiles resolve (${sample(urls, 4)}).${invBits.length ? ' ' + invBits.join('; ') + '.' : ''} Verify exact name-string, logo and NAP consistency on each profile manually.`, [], metrics);
};

// ---------------------------------------------------------------------------
// 704-715: content design & accessibility-lite
// ---------------------------------------------------------------------------

function contentPagesOf(site) {
  return site.pages.filter((p) => {
    const c = site.classOf(p);
    return (c.isArticle || c.isService || c.isLocation || c.isHome) && (p.doc.wordCount || 0) >= 250;
  });
}

// 704: Flesch Reading Ease 50-65 on main content pages
checkers[704] = async (ctx) => {
  const site = getSite(ctx);
  const targets = contentPagesOf(site);
  if (!targets.length) return na('No content pages with ≥250 words to score.');
  return targets.map((p) => {
    const st = fleschStats(p.doc.text);
    if (!st) return item(p.url, 'pass', 'Too little sentence structure to score reliably.');
    const longSentences = st.avgSentenceWords > 25;
    if (st.fre < 50 || st.fre > 65) {
      const direction = st.fre < 50 ? 'harder' : 'easier';
      return item(p.url, 'warn', `Flesch ${st.fre} on ${shortPath(p.url)} (${direction} than the 50-65 general-service band; 30-50 is acceptable for technical content). Avg sentence ${st.avgSentenceWords} words${longSentences ? ' (>25 — shorten)' : ''}.`, `FRE ${st.fre}`);
    }
    if (longSentences) return item(p.url, 'warn', `Flesch ${st.fre} OK but average sentence is ${st.avgSentenceWords} words (target <25) on ${shortPath(p.url)}.`, `avg sentence ${st.avgSentenceWords} words`);
    return item(p.url, 'pass', `Flesch ${st.fre}, avg sentence ${st.avgSentenceWords} words.`);
  });
};

// 705: five-second test heuristics on the mobile fold
checkers[705] = async (ctx) => {
  const site = getSite(ctx);
  const targets = uniq([...(site.homepage ? [site.homepage] : []), ...site.servicePages, ...site.locationPages]);
  if (!targets.length) return na('No homepage/service/location pages to evaluate.');
  return targets.map((p) => {
    const misses = [];
    const fold = p.doc.fold || {};
    const h1 = (p.doc.h1 && p.doc.h1[0] && collapseWs(p.doc.h1[0].text)) || '';
    if (!fold.h1Present || !h1) misses.push('no H1 in the fold region');
    else {
      const h1l = h1.toLowerCase();
      if (site.categoryTokens.length && !site.categoryTokens.some((t) => h1l.includes(t))) misses.push(`H1 does not name the service (expected a token like ${sample(site.categoryTokens, 2)}): "${h1.slice(0, 50)}"`);
      if (site.cityName && !h1l.includes(site.cityName.toLowerCase())) misses.push(`H1 does not name the place ("${site.cityName}")`);
    }
    if (!fold.ctaPresent) misses.push('no primary CTA near the top');
    if (!TRUST_TOKEN_RE.test(String(p.doc.text || '').slice(0, 2500))) misses.push('no trust proof element (licence/rating/reviews/years) near the top');
    if (misses.length) return item(p.url, 'warn', `Five-second test risks on ${shortPath(p.url)}: ${misses.join('; ')}. (Heuristic on markup order — confirm on a 390×844 viewport.)`, misses[0]);
    return item(p.url, 'pass', 'Fold names service/place, has a CTA and a trust element.');
  });
};

// 706: headings phrased as queries
checkers[706] = async (ctx) => {
  const site = getSite(ctx);
  const targets = site.pages.filter((p) => {
    const c = site.classOf(p);
    const subs = (p.doc.headings || []).filter((h) => h.level >= 2 && h.level <= 3 && collapseWs(h.text));
    return (c.isArticle || c.isService || c.isLocation) && subs.length >= 3;
  });
  if (!targets.length) return na('No content pages with ≥3 subheadings.');
  return targets.map((p) => {
    const subs = (p.doc.headings || []).filter((h) => h.level >= 2 && h.level <= 3 && collapseWs(h.text));
    const q = subs.filter((h) => QUESTION_HEADING_RE.test(collapseWs(h.text)));
    const share = Math.round((q.length / subs.length) * 100);
    if (q.length === 0) return item(p.url, 'warn', `0/${subs.length} subheadings are query-phrased on ${shortPath(p.url)} (all label-style, e.g. "${collapseWs(subs[0].text).slice(0, 40)}"). Phrase key headings as the question a searcher types.`, 'no question-form headings');
    return item(p.url, 'pass', `${q.length}/${subs.length} subheadings (${share}%) are query-phrased.`);
  });
};

// 707: answer-first structure under each H2
checkers[707] = async (ctx) => {
  const site = getSite(ctx);
  const targets = site.pages.filter((p) => (p.doc.headingAnswers || []).length >= 2 && (p.doc.wordCount || 0) >= 300);
  if (!targets.length) return na('No pages with enough H2/H3 sections to evaluate.');
  const PRONOUN_RE = /^(it|this|these|those|they|that|there|we|he|she)\b/i;
  const META_RE = /in this (article|guide|post|section|page)|below (we|you)|as mentioned/i;
  return targets.map((p) => {
    const secs = (p.doc.headingAnswers || []).filter((h) => collapseWs(h.firstWords));
    if (!secs.length) return item(p.url, 'warn', `Sections on ${shortPath(p.url)} have no immediate text under headings.`, 'empty sections');
    const bad = [];
    for (const s of secs) {
      const fs = firstSentence(s.firstWords);
      if (PRONOUN_RE.test(fs) || META_RE.test(fs)) bad.push(`"${collapseWs(s.heading).slice(0, 40)}" → "${fs.slice(0, 50)}"`);
    }
    if (bad.length / secs.length > 0.3) return item(p.url, 'warn', `${bad.length}/${secs.length} sections on ${shortPath(p.url)} open with a pronoun or meta-reference instead of a declarative answer, e.g. ${bad[0]}.`, `${bad.length}/${secs.length} not answer-first`);
    return item(p.url, 'pass', `${secs.length - bad.length}/${secs.length} sections open answer-first.`);
  });
};

// 708: TOC with real anchor links on >1200-word pages
checkers[708] = async (ctx) => {
  const site = getSite(ctx);
  const targets = site.pages.filter((p) => (p.doc.wordCount || 0) > 1200);
  if (!targets.length) return na('No pages over 1,200 words.');
  return targets.map((p) => {
    const headingIds = (p.doc.headings || []).filter((h) => h.id).length;
    const hashLinks = (p.doc.links || []).filter((l) => l && typeof l.raw === 'string' && l.raw.includes('#') && l.internal).length;
    const tocToken = /table of contents|on this page|in this (guide|article)|jump to|quick links/i.test(String(p.doc.text || '').slice(0, 6000));
    if (hashLinks >= 3 || (tocToken && headingIds >= 3)) return item(p.url, 'pass', `TOC signals: ${hashLinks} anchor links, ${headingIds} heading ids${tocToken ? ', TOC label' : ''}.`);
    if (headingIds === 0) return item(p.url, 'warn', `${p.doc.wordCount}-word page ${shortPath(p.url)} has no heading ids at all — no TOC/anchor navigation is possible.`, 'no heading ids');
    return item(p.url, 'warn', `${p.doc.wordCount}-word page ${shortPath(p.url)} shows no TOC (no anchor links or TOC label found; ${headingIds} heading ids exist). Add an HTML TOC linking to heading ids.`, 'no TOC detected');
  });
};

// 709: human-readable heading ids
checkers[709] = async (ctx) => {
  const site = getSite(ctx);
  const GENERIC_ID_RE = /^(section|sec|heading|head|h|title|content|anchor|el|elem|id|part|block)?[-_]?\d+$|^[0-9a-f]{8,}$|^toc[-_]?\d+$/i;
  const targets = site.pages.filter((p) => (p.doc.headings || []).filter((h) => h.level >= 2 && h.level <= 3).length >= 3);
  if (!targets.length) return na('No pages with ≥3 subheadings.');
  return targets.map((p) => {
    const subs = (p.doc.headings || []).filter((h) => h.level >= 2 && h.level <= 3);
    const withId = subs.filter((h) => h.id);
    if (!withId.length) {
      if ((p.doc.wordCount || 0) > 800) return item(p.url, 'warn', `No ids on any of ${subs.length} subheadings on ${shortPath(p.url)} — sections cannot be deep-linked or cited with #:~:text.`, 'no heading ids');
      return item(p.url, 'pass', 'Short page; heading ids optional.');
    }
    const generic = withId.filter((h) => GENERIC_ID_RE.test(h.id));
    if (generic.length) return item(p.url, 'fail', `${generic.length}/${withId.length} heading ids on ${shortPath(p.url)} are machine-generated (e.g. id="${generic[0].id}") — use slugs like id="how-much-does-it-cost".`, `generic ids like "${generic[0].id}"`);
    return item(p.url, 'pass', `${withId.length} human-readable heading ids (e.g. "${withId[0].id}").`);
  });
};

// 710: wall-of-text paragraphs (>90 words) as mobile 4-line proxy
checkers[710] = async (ctx) => {
  const site = getSite(ctx);
  const targets = site.pages.filter((p) => (p.doc.wordCount || 0) >= 200);
  if (!targets.length) return na('No pages with ≥200 words.');
  return targets.map((p) => {
    const walls = (p.doc.paragraphs || []).filter((t) => wordsOf(t).length > 90);
    if (!walls.length) return item(p.url, 'pass', 'No paragraphs over 90 words.');
    const worst = Math.max(...walls.map((t) => wordsOf(t).length));
    return item(p.url, 'warn', `${walls.length} paragraph(s) over 90 words (worst ${worst}) on ${shortPath(p.url)} — far beyond 4 mobile lines. Break every ~300 words with a structural element.`, `${walls.length} wall-of-text paragraphs`);
  });
};

// 711: pricing/comparison data present but no HTML table
checkers[711] = async (ctx) => {
  const site = getSite(ctx);
  const PRICE_RE = /\b(price list|pricing|prices|our rates|rates|fees|packages|price)\b/i;
  const COMPARE_RE = /\b(vs\.?|versus|compare|comparison)\b/i;
  const HOURS_RE = /\b(opening hours|business hours|working hours|service areas)\b/i;
  const items = [];
  for (const p of site.pages) {
    const text = String(p.doc.text || '');
    const currency = (text.match(/[$€£]\s?\d|(?:\b(?:usd|bhd|aed|sar|kwd|qar|omr|eur|gbp)\b)\s?\.?\d?/gi) || []).length;
    const signals = [];
    if (PRICE_RE.test(text) && currency >= 2) signals.push('pricing');
    if (COMPARE_RE.test(text) && (site.classOf(p).isArticle || site.classOf(p).isService)) signals.push('comparison');
    if (HOURS_RE.test(text)) signals.push('hours/service-areas');
    if (!signals.length) continue;
    if ((p.doc.tables || []).length === 0) {
      items.push(item(p.url, 'warn', `${shortPath(p.url)} carries ${signals.join(' + ')} content (${currency} currency tokens) but zero HTML tables — if the data is in an image or JS chart, LLMs and Google cannot read it.`, `${signals.join('+')} with no table`));
    } else {
      items.push(item(p.url, 'pass', `${signals.join(' + ')} content backed by ${(p.doc.tables || []).length} HTML table(s).`));
    }
  }
  if (!items.length) return na('No pages with pricing/comparison/hours signals detected.');
  return items;
};

// 712: mobile typography — not measurable without a rendered viewport
checkers[712] = async (ctx) => {
  const site = getSite(ctx);
  const noViewport = site.pages.filter((p) => !p.doc.hasViewportMeta);
  const rendered = site.pages.filter((p) => p.renderedDoc).length;
  const seen = `${site.pages.length - noViewport.length}/${site.pages.length} pages carry a viewport meta${rendered ? `; ${rendered} rendered samples exist but computed font sizes/line length/tap targets are not captured` : '; no rendered sample available'}.`;
  return needsData(`Typography (body ≥16px, line-height ≥1.5, 45-75 char lines, contrast ≥4.5:1, tap targets ≥24×24px) needs computed styles from a real device or Lighthouse run. ${seen} Run Lighthouse mobile or axe DevTools on one URL per template.`);
};

// 713: WCAG 2.2 AA — needs axe/Lighthouse; report what the crawl can see
checkers[713] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  let missingAlt = 0;
  let noLang = 0;
  let noMain = 0;
  for (const p of site.pages) {
    if ((p.doc.images || []).some((i) => i && i.src && i.alt === null)) missingAlt += 1;
    if (!p.doc.lang) noLang += 1;
    if (!(p.doc.semantics && p.doc.semantics.main)) noMain += 1;
  }
  return needsData(`WCAG 2.2 AA conformance needs axe DevTools or Lighthouse Accessibility (target ≥95) plus a manual pass on the 2.2 additions (Focus Not Obscured, Focus Appearance, Dragging, Target Size, Consistent Help, Redundant Entry, Accessible Authentication). Crawl-visible signals: ${missingAlt}/${site.pages.length} pages have images missing alt, ${noLang} pages lack a lang attribute, ${noMain} lack <main>. Color contrast is not measurable from static HTML.`);
};

// 714: semantic structure per page (h1, levels, landmarks, table headers)
checkers[714] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  return site.pages.map((p) => {
    const issues = [];
    const h1n = (p.doc.h1 || []).filter((h) => collapseWs(h.text)).length;
    if (h1n !== 1) issues.push(`${h1n} h1s`);
    let prev = null;
    let skips = 0;
    for (const h of p.doc.headings || []) {
      if (prev !== null && h.level > prev + 1) skips += 1;
      prev = h.level;
    }
    if (skips) issues.push(`${skips} skipped heading level(s)`);
    const sem = p.doc.semantics || {};
    if (!sem.main) issues.push('no <main>');
    if (!sem.nav) issues.push('no <nav>');
    const badTables = (p.doc.tables || []).filter((t) => t.rows > 1 && !t.hasThScope).length;
    if (badTables) issues.push(`${badTables} table(s) without <th scope>`);
    if (issues.length) return item(p.url, 'warn', `Semantic gaps on ${shortPath(p.url)}: ${issues.join('; ')}. (div-onclick controls are not detectable from static parse.) LLM extractors segment on this same structure.`, issues[0]);
    return item(p.url, 'pass', 'One h1, no skips, main/nav landmarks, tables with th scope.');
  });
};

// 715: alt discipline — missing attr vs intentional alt=""
checkers[715] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  return site.pages.map((p) => {
    let missing = 0;
    let empty = 0;
    let filenameAlt = 0;
    let described = 0;
    for (const img of p.doc.images || []) {
      if (!img || !img.src || /^data:/i.test(img.src)) continue;
      if (img.alt === null) missing += 1;
      else if (String(img.alt).trim() === '') empty += 1;
      else if (/\.(jpe?g|png|webp|gif|avif)\s*$/i.test(String(img.alt)) || /^(dsc|img)[-_]?\d+/i.test(String(img.alt))) filenameAlt += 1;
      else described += 1;
    }
    if (!missing && !filenameAlt) return item(p.url, 'pass', `${described} described, ${empty} explicitly decorative (alt=""), none missing the attribute.`);
    const parts = [];
    if (missing) parts.push(`${missing} image(s) missing the alt attribute entirely (use alt="" if decorative)`);
    if (filenameAlt) parts.push(`${filenameAlt} filename-as-alt`);
    return item(p.url, 'warn', `Alt discipline on ${shortPath(p.url)}: ${parts.join('; ')}; ${described} described, ${empty} decorative.`, parts[0]);
  });
};

// ---------------------------------------------------------------------------
// 717-735: trust signals + local lead-gen CRO
// ---------------------------------------------------------------------------

// 717: footer address text sitewide + PostalAddress schema
checkers[717] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const withAddr = site.pages.filter((p) => ((p.doc.napCandidates && p.doc.napCandidates.addressesText) || []).length > 0);
  const missing = site.pages.filter((p) => !withAddr.includes(p));
  const hasPostal = site.pages.some((p) => jsonLdNodes(p.doc).some((n) => hasType(n, /^PostalAddress$/) || (n.address && typeof n.address === 'object')));
  const declared = site.business && site.business.address ? site.business.address : null;
  let declaredOk = null;
  if (declared && withAddr.length) {
    declaredOk = withAddr.some((p) => addressMatches(declared, p.doc.napCandidates.addressesText));
  }
  const ratio = withAddr.length / site.pages.length;
  const aff = missing.slice(0, 50).map((p) => ({ url: p.url, note: 'no footer address text' }));
  const metrics = { pagesWithAddressText: withAddr.length, pages: site.pages.length, postalAddressSchema: hasPostal };
  if (ratio < 0.8) return res('fail', `Address text found on only ${withAddr.length}/${site.pages.length} pages — the footer address must render as crawlable text sitewide (an image-only address fails).${hasPostal ? '' : ' No PostalAddress schema found either.'}`, aff, metrics);
  if (declaredOk === false) return res('fail', `Footer address text (e.g. "${sample(withAddr[0].doc.napCandidates.addressesText, 1)}") does not match the declared GBP address "${collapseWs(declared).slice(0, 60)}".`, aff, metrics);
  if (!hasPostal) return res('warn', `Address text on ${withAddr.length}/${site.pages.length} pages${declaredOk ? ', matching declared GBP address' : ''}, but no PostalAddress JSON-LD wraps it.`, aff, metrics);
  return res('pass', `Address text on ${withAddr.length}/${site.pages.length} pages${declaredOk ? ' (matches declared GBP address)' : ''} + PostalAddress schema present.`, aff, metrics);
};

// 718: tel: link matches footer phone text (and GBP) — footer-scoped 570
checkers[718] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.pages.length) return needsData('No HTML pages crawled.');
  const inv = phoneInventory(site);
  const declared = site.business && site.business.phone ? site.business.phone : null;
  if (!inv.telPhones.size && !inv.textPhones.size) return res('fail', 'No phone found anywhere — neither tel: links nor visible phone text. A local phone as text AND tel: link is required sitewide.');
  if (!inv.telPhones.size) return res('fail', `Phone appears as text (${describePhones(inv.textPhones, 3)}) but there is no tel: link on any page.`, [], { textPhones: inv.textPhones.size });
  if (!inv.textPhones.size) return res('fail', `tel: links exist (${describePhones(inv.telPhones, 3)}) but no visible phone text was found — the number must render as text too.`, [], { telPhones: inv.telPhones.size });
  const agree = digitsSetMatch(inv.telPhones, inv.textPhones).length > 0;
  if (!agree) return res('fail', `tel: link numbers (${describePhones(inv.telPhones, 3)}) do not match the visible text numbers (${describePhones(inv.textPhones, 3)}) in server HTML — a server-side DNI swap is corrupting NAP (see checks 570/572).`, [], { telPhones: inv.telPhones.size, textPhones: inv.textPhones.size });
  if (declared) {
    const telOk = [...inv.telPhones.keys()].some((d) => samePhone(d, declared));
    if (!telOk) return res('fail', `tel:/text phones (${describePhones(inv.telPhones, 3)}) do not include the declared GBP phone ${declared}.`, [], { telPhones: inv.telPhones.size });
  }
  return res('pass', `tel: links and visible text agree (${describePhones(inv.telPhones, 3)})${declared ? ` and match declared GBP phone ${declared}` : ''} in server-rendered HTML.`, [], { telPhones: inv.telPhones.size, textPhones: inv.textPhones.size });
};

// 719: credential claims should link to a public register (heuristic)
checkers[719] = async (ctx) => {
  const site = getSite(ctx);
  const CLAIM_RE = /(licen[cs]ed?|licen[cs]e (no|number|#)|certified|accredited|iso ?\d{4,5}|member of|registered with|cr no|commercial registration)/i;
  const REGISTER_RE = /(\.gov(\.[a-z]{2})?\/|registry|register|verification|verify|lookup|licen[cs]e|accreditation|moci|municipality)/i;
  const claimPages = site.pages.filter((p) => CLAIM_RE.test(String(p.doc.text || '')));
  if (!claimPages.length) return na('No credential/licence claims detected in page text.');
  const unverified = [];
  for (const p of claimPages) {
    const hasRegisterLink = (p.doc.links || []).some((l) => l && !l.internal && REGISTER_RE.test(String(l.href)));
    if (!hasRegisterLink) unverified.push({ url: p.url, note: 'credential claim without a register link' });
  }
  if (unverified.length === claimPages.length) return res('warn', `${claimPages.length} page(s) make credential/licence claims but none link to a public register or verification page — unverifiable badges are worth less than no badge. Add issuer, credential number, valid-through date and the register URL.`, unverified, { claimPages: claimPages.length });
  if (unverified.length) return res('warn', `${unverified.length}/${claimPages.length} credential-claiming pages lack a link to a public register.`, unverified, { claimPages: claimPages.length });
  return res('pass', `All ${claimPages.length} credential-claiming pages link out to a register/verification URL. (Credential number + valid-through date need manual confirmation.)`, [], { claimPages: claimPages.length });
};

// 720: team page with names + non-stock photos (heuristic)
checkers[720] = async (ctx) => {
  const site = getSite(ctx);
  const STOCK_RE = /(shutterstock|istock|gettyimages|depositphotos|stock-photo|adobestock|123rf|dreamstime|unsplash|pexels|placeholder|avatar-default)/i;
  const team = site.pages.find((p) => TEAM_RE.test(pathOf(p.url))) ||
    site.aboutPages.find((p) => ((String(p.doc.text || '').match(NAME_RE) || []).length >= 3 && (p.doc.images || []).length >= 2));
  if (!team) return res('warn', 'No team page detected (no /team|/staff|/people path and no About page with multiple named people + photos). A team page with real names, titles, non-stock photos and bios is a primary trust signal.');
  const names = uniq(String(team.doc.text || '').match(NAME_RE) || []);
  const photos = (team.doc.images || []).filter((i) => i && i.src && !/^data:/i.test(i.src) && !/(logo|icon|sprite)/i.test(i.src));
  const stock = photos.filter((i) => STOCK_RE.test(String(i.src)));
  const problems = [];
  if (names.length < 2) problems.push(`only ${names.length} full name(s) detected`);
  if (photos.length < 2) problems.push(`only ${photos.length} candidate photo(s)`);
  if (stock.length) problems.push(`${stock.length} photo(s) from stock/placeholder sources (${sample(stock.map((s) => String(s.src).split('/').pop()), 2)})`);
  if (problems.length) return res('warn', `Team page ${shortPath(team.url)}: ${problems.join('; ')}. Reverse-image-search remaining photos manually — stock-photo teams are the loudest low-trust signal.`, [{ url: team.url, note: problems[0] }], { namesDetected: names.length, photos: photos.length });
  return res('pass', `Team page ${shortPath(team.url)} shows ${names.length} named people and ${photos.length} photos with no stock-source filenames. (Reverse-image search still recommended.)`, [{ url: team.url, note: 'team page' }], { namesDetected: names.length, photos: photos.length });
};

// 721: testimonials carry names/dates (heuristic)
checkers[721] = async (ctx) => {
  const site = getSite(ctx);
  const T_RE = /(testimonials?|what our (clients|customers) say|customer reviews|client feedback)/i;
  const targets = site.pages.filter((p) => T_RE.test(String(p.doc.text || '')) || /(^|\/)testimonials?(\/|$)/.test(pathOf(p.url)));
  if (!targets.length) return na('No testimonial content detected.');
  return targets.map((p) => {
    const text = String(p.doc.text || '');
    const names = (text.match(NAME_RE) || []).length;
    const initialsOnly = /[—–-]\s*[A-Z]\.\s*[A-Z]\.?/.test(text);
    const dates = visibleDates(text).size > 0 || /\b(20\d{2})\b/.test(text);
    const problems = [];
    if (names < 1 || initialsOnly) problems.push(initialsOnly ? 'initials-only attribution ("J.S." style is noise)' : 'no full-name attributions found');
    if (!dates) problems.push('no dates on testimonials');
    if (problems.length) return item(p.url, 'warn', `Testimonials on ${shortPath(p.url)}: ${problems.join('; ')}. Add full name, company/neighbourhood, date and the specific result.`, problems[0]);
    return item(p.url, 'pass', `Testimonials carry named attributions and date signals. (Photos/results specificity need manual review.)`);
  });
};

// 722: case studies show numbered outcomes (heuristic)
checkers[722] = async (ctx) => {
  const site = getSite(ctx);
  const targets = site.pages.filter((p) => CASESTUDY_RE.test(pathOf(p.url)) || /case stud(y|ies)|success stor(y|ies)/i.test(String((p.doc.title && p.doc.title.text) || '')));
  if (!targets.length) return na('No case-study/portfolio pages detected.');
  const OUTCOME_RE = /\b\d+(\.\d+)?\s?%|\b(increased|decreased|reduced|grew|saved|generated|doubled|tripled|cut)\b[^.]{0,60}\d/i;
  return targets.map((p) => {
    if (OUTCOME_RE.test(String(p.doc.text || ''))) return item(p.url, 'pass', 'Numeric outcome present — the figure LLMs quote.');
    return item(p.url, 'warn', `Case-study page ${shortPath(p.url)} has no measured numeric outcome (%, figure + timeframe). Add starting condition, intervention, measured result and client name.`, 'no numbered outcome');
  });
};

// 723: form pages — TLS, third-party scripts, privacy statement
checkers[723] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.formPages.length) return na('No lead forms found in the crawl.');
  const siteHost = (() => { try { return new URL(site.crawl.finalOrigin || site.crawl.origin || site.pages[0].url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  return site.formPages.map((p) => {
    const https = /^https:/i.test(p.url);
    const mixed = (p.doc.mixedContentCandidates || []).length;
    const thirdParty = uniq((p.doc.scripts || [])
      .filter((s) => s && s.src)
      .map((s) => { try { return new URL(s.src).hostname.replace(/^www\./, ''); } catch { return ''; } })
      .filter((h) => h && siteHost && h !== siteHost && !h.endsWith('.' + siteHost)));
    const privacy = (p.doc.links || []).some((l) => l && (/privacy/i.test(String(l.href)) || /privacy/i.test(String(l.text))));
    if (!https || mixed) return item(p.url, 'fail', `Form page ${shortPath(p.url)}: ${!https ? 'served over HTTP' : ''}${!https && mixed ? ' and ' : ''}${mixed ? mixed + ' mixed-content subresources' : ''}.`, !https ? 'not HTTPS' : 'mixed content');
    if (!privacy) return item(p.url, 'warn', `Form page ${shortPath(p.url)} has no visible privacy link/statement near the form. Third-party scripts present: ${thirdParty.length ? sample(thirdParty, 5) : 'none'} — each must appear in the privacy policy.`, 'no privacy statement');
    return item(p.url, 'pass', `HTTPS, no mixed content, privacy link present. Third-party scripts to verify against the privacy policy: ${thirdParty.length ? sample(thirdParty, 5) : 'none'}.`);
  });
};

// 724: badges without verification links (heuristic)
checkers[724] = async (ctx) => {
  const site = getSite(ctx);
  const BADGE_RE = /(badge|seal|award|accredit|certif|trust|iso-?\d)/i;
  const badgePages = site.pages.filter((p) => (p.doc.images || []).some((i) => i && i.src && BADGE_RE.test(String(i.src))));
  if (!badgePages.length) return na('No badge/seal/award imagery detected.');
  const REGISTER_RE = /(\.gov|registry|register|verification|verify|accreditation|trustpilot|google\.com\/maps)/i;
  const unlinked = badgePages.filter((p) => !(p.doc.links || []).some((l) => l && !l.internal && REGISTER_RE.test(String(l.href))));
  if (unlinked.length) return res('warn', `${unlinked.length}/${badgePages.length} pages show badge/award imagery with no outbound verification link. Remove any badge not issued by a verifying body or link it to its verification page.`, unlinked.slice(0, 50).map((p) => ({ url: p.url, note: 'badge without verification link' })), { badgePages: badgePages.length });
  return res('pass', `All ${badgePages.length} badge-bearing pages also link out to a verification/registry URL.`, [], { badgePages: badgePages.length });
};

// 725: About + Contact answer the four trust questions (token heuristic)
checkers[725] = async (ctx) => {
  const site = getSite(ctx);
  const pagesToScan = [...site.aboutPages, ...site.contactPages];
  if (!pagesToScan.length) return res('warn', 'No About or Contact page found — the four questions (who owns this, how long operating, where physically, who to contact) have nowhere to be answered. See check 105.');
  const text = pagesToScan.map((p) => String(p.doc.text || '')).join(' ');
  const answered = [];
  const missing = [];
  if (/(founded by|owner|founder|managing director|ceo|proprietor|family.?owned)/i.test(text)) answered.push('who owns it'); else missing.push('who owns it');
  if (/(since (19|20)\d{2}|founded in (19|20)\d{2}|est\.? ?(19|20)\d{2}|(\d{1,2})\+? years)/i.test(text)) answered.push('how long operating'); else missing.push('how long operating');
  if (pagesToScan.some((p) => ((p.doc.napCandidates && p.doc.napCandidates.addressesText) || []).length)) answered.push('where physically'); else missing.push('where physically');
  if (pagesToScan.some((p) => (p.doc.telLinks || []).length || (p.doc.mailtoLinks || []).length) || NAME_RE.test(text)) answered.push('who to speak to'); else missing.push('who to speak to');
  const aff = pagesToScan.slice(0, 4).map((p) => ({ url: p.url, note: '' }));
  if (missing.length >= 2) return res('warn', `About/Contact answer only ${answered.length}/4 trust questions (${answered.join(', ') || 'none'}); missing: ${missing.join(', ')}. This text is the substrate for the entity description Google and LLMs generate.`, aff, { answered: answered.length });
  if (missing.length === 1) return res('warn', `About/Contact answer 3/4 trust questions; missing: ${missing[0]}.`, aff, { answered: 3 });
  return res('pass', 'About/Contact carry ownership, longevity, physical address and a direct contact — all four trust questions covered.', aff, { answered: 4 });
};

// 726: form field-count against the conversion cliff
checkers[726] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.formPages.length) return na('No lead forms found in the crawl.');
  return site.formPages.map((p) => {
    let maxReq = 0;
    let maxTotal = 0;
    for (const f of leadFormsOf(p.doc)) {
      const fields = countableFields(f);
      maxTotal = Math.max(maxTotal, fields.length);
      maxReq = Math.max(maxReq, fields.filter((fl) => fl.required).length);
    }
    if (maxReq > 5) return item(p.url, 'fail', `Form on ${shortPath(p.url)} requires ${maxReq} fields — the CVR collapse sits between 5 and 7 (5 fields 17.0% → 7 fields 11.4%). (If this is a multi-step form, static HTML cannot tell — mark accepted-risk.)`, `${maxReq} required fields`);
    if (maxTotal > 7) return item(p.url, 'warn', `Form on ${shortPath(p.url)} renders ${maxTotal} fields total (required ${maxReq}). Above 7 fields median CVR drops to 11.4%. Multi-step structure is not detectable statically.`, `${maxTotal} total fields`);
    return item(p.url, 'pass', `Max ${maxTotal} fields (${maxReq} required) — under the cliff.`);
  });
};

// 727: multi-step needed when fields exceed 5
checkers[727] = async (ctx) => {
  const site = getSite(ctx);
  if (!site.formPages.length) return na('No lead forms found in the crawl.');
  return site.formPages.map((p) => {
    let maxTotal = 0;
    for (const f of leadFormsOf(p.doc)) maxTotal = Math.max(maxTotal, countableFields(f).length);
    if (maxTotal > 5) return item(p.url, 'warn', `Form on ${shortPath(p.url)} renders ${maxTotal} fields in one page-load — over 5 fields, a multi-step flow with a progress indicator lifts CVR (+19-21% at 7 fields, progress bar +11-15%). Whether steps are hidden client-side is not detectable statically.`, `${maxTotal} fields, multi-step unverified`);
    return item(p.url, 'pass', `Max ${maxTotal} fields — multi-step not required.`);
  });
};

// 729: tel: in header, sticky/second call CTA on service pages
checkers[729] = async (ctx) => {
  const site = getSite(ctx);
  const targets = uniq([...(site.homepage ? [site.homepage] : []), ...site.servicePages, ...site.locationPages]);
  if (!targets.length) return na('No homepage/service/location pages to evaluate.');
  const STICKY_RE = /(sticky|fixed-bar|call-?bar|floating|fab)/i;
  return targets.map((p) => {
    const tels = (p.doc.telLinks || []).length;
    if (!tels) return item(p.url, 'fail', `No tel: link at all on ${shortPath(p.url)} — calls are the dominant local conversion.`, 'no tel: link');
    const early = p.doc.fold && p.doc.fold.telPresent;
    const stickyAsset = [...(p.doc.scripts || []), ...(p.doc.stylesheets || [])].some((s) => s && STICKY_RE.test(String(s.src || s.href || '')));
    if (!early) return item(p.url, 'warn', `tel: link exists but not in the header/fold region of ${shortPath(p.url)}. Add a header tel: CTA${stickyAsset ? '' : ' and a sticky call bar (no sticky-bar asset detected)'}.`, 'tel not in header region');
    if (tels < 2) return item(p.url, 'warn', `Only one tel: link on ${shortPath(p.url)} — add a second call CTA at the end of the page.${stickyAsset ? '' : ' (Sticky call bar not detectable; verify on device.)'}`, 'single tel CTA');
    return item(p.url, 'pass', `${tels} tel: links incl. header region.${stickyAsset ? ' Sticky-bar asset detected.' : ' (Sticky bar not verifiable statically.)'}`);
  });
};

// 730: WhatsApp entry point with prefilled text
checkers[730] = async (ctx) => {
  const site = getSite(ctx);
  const all = [];
  for (const p of site.pages) for (const w of p.doc.waLinks || []) all.push({ url: p.url, link: w });
  if (!all.length) {
    return res('warn', 'No WhatsApp entry point (wa.me / api.whatsapp.com) found on any page. In GCC/MENA markets WhatsApp typically outperforms forms — add https://wa.me/<E164>?text=<prefill naming the source page> and instrument it as a GA4 event.', [], { waLinks: 0 });
  }
  const prefilled = all.filter((e) => /[?&]text=/i.test(e.link));
  if (!prefilled.length) {
    return res('warn', `${all.length} WhatsApp link(s) found (e.g. ${sample(uniq(all.map((e) => e.link)), 2)}) but none carries a ?text= prefill identifying the source page — attribution is lost. GA4 instrumentation not verifiable from HTML.`, uniq(all.map((e) => e.url)).slice(0, 50).map((u) => ({ url: u, note: 'wa link without prefill' })), { waLinks: all.length, prefilled: 0 });
  }
  return res('pass', `WhatsApp entry with ?text= prefill present (${sample(uniq(prefilled.map((e) => e.link)), 2)}) on ${uniq(prefilled.map((e) => e.url)).length} page(s). Verify the GA4 click event separately.`, [], { waLinks: all.length, prefilled: prefilled.length });
};

// 731: chat widget inventory + CLS caution
checkers[731] = async (ctx) => {
  const site = getSite(ctx);
  const CHAT_RE = /(intercom|tawk\.to|crisp\.chat|drift\.com|livechat|zendesk|zopim|tidio|hubspot|smartsupp|olark|freshchat|liveperson|chatwoot|gorgias)/i;
  const found = new Map();
  for (const p of site.pages) {
    for (const s of p.doc.scripts || []) {
      if (s && s.src && CHAT_RE.test(s.src)) {
        const vendor = (String(s.src).match(CHAT_RE) || ['chat'])[0];
        if (!found.has(vendor)) found.set(vendor, { url: p.url, sync: !s.async && !s.defer });
      }
    }
  }
  if (!found.size) return na('No chat widget script detected on any page.');
  const syncOnes = [...found.entries()].filter(([, v]) => v.sync);
  if (syncOnes.length) {
    return res('warn', `Chat widget(s) ${[...found.keys()].join(', ')} detected; ${syncOnes.map(([k]) => k).join(', ')} load synchronously (no async/defer) — likely not lazy-loaded after LCP. Also verify: no CLS, does not cover the click-to-call button, dismissible, keyboard-accessible.`, [...found.values()].slice(0, 10).map((v) => ({ url: v.url, note: 'chat widget script' })), { vendors: found.size });
  }
  return needsData(`Chat widget(s) detected loading async/defer: ${[...found.keys()].join(', ')}. Lazy-after-LCP, CLS impact and whether it covers the call button need a rendered/Lighthouse check.`);
};

// 735: interactive tool present (calculator/estimator/checker)
checkers[735] = async (ctx) => {
  const site = getSite(ctx);
  const isServiceSite = site.servicePages.length > 0 || (site.business && site.business.category);
  const TOOL_URL_RE = /(calculat|estimat|quiz|checker|configurator|quote|cost-tool|pricing-tool)/i;
  const TOOL_TEXT_RE = /(calculator|cost estimator|get an (instant )?estimate|instant quote|eligibility checker|sizing tool|comparison tool)/i;
  const toolPages = [];
  for (const p of site.pages) {
    const urlHit = TOOL_URL_RE.test(pathOf(p.url));
    const textHit = TOOL_TEXT_RE.test(String(p.doc.text || ''));
    const numberInputs = (p.doc.forms || []).reduce((acc, f) => acc + countableFields(f).filter((fl) => ['number', 'range'].includes(String(fl.type).toLowerCase()) || ['numeric', 'decimal'].includes(String(fl.inputmode || ''))).length, 0);
    if ((urlHit || textHit) && (numberInputs >= 1 || urlHit)) toolPages.push({ url: p.url, note: `${urlHit ? 'tool URL' : 'tool text'}${numberInputs ? `, ${numberInputs} numeric input(s)` : ''}` });
  }
  if (toolPages.length) return res('pass', `Interactive-tool signals on ${toolPages.length} page(s): ${sample(toolPages.map((t) => shortPath(t.url)), 3)}. Verify it works without an email gate and explains its methodology in HTML text.`, toolPages, { toolPages: toolPages.length });
  if (!isServiceSite) return na('Not identifiably a service site; interactive-tool check skipped.');
  return res('warn', 'No interactive tool (cost estimator, sizing tool, eligibility checker, comparison tool) detected. This is the highest-yield single link asset for service businesses — build one, ungated, on its own URL with an HTML methodology section.');
};
