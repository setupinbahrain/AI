// src/crawler/parse.js
// Pure cheerio-based HTML → PageDoc parser. No network, never throws:
// on any failure a complete, empty-shaped PageDoc is returned.

import * as cheerio from 'cheerio';

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'svg']);
const STREETISH_RE =
  /\b(street|st|road|rd|avenue|ave|boulevard|blvd|building|bldg|block|blk|suite|ste|unit|floor|flat|office|shop|highway|hwy|lane|ln|drive|dr|way|plaza|square|complex|tower|centre|center|district|area|p\.?\s?o\.?\s?box|zip|postal|manama|city)\b/i;
const CTA_TEXT_RE =
  /\b(call (us|now|today)|contact( us)?|get (a |your )?(free )?(quote|estimate|consultation)|book (now|online|today|an? appointment)|request (a )?(quote|callback|call|appointment|demo)|enquire|inquire( now)?|order (now|online)|buy now|get started|start now|schedule|free (quote|estimate|consultation)|whatsapp( us)?|learn more)\b/i;

function collapse(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

function wordsOf(s) {
  const t = collapse(s);
  return t ? t.split(' ') : [];
}

function tagName(node) {
  return node && node.name ? String(node.name).toLowerCase() : '';
}

function isSkipped(node) {
  if (!node) return true;
  const name = tagName(node);
  return SKIP_TAGS.has(name) || SKIP_TAGS.has(node.type);
}

/** Visible text of a DOM node, skipping script/style/noscript/template/svg. */
function rawText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.data || '';
  if (node.type === 'comment' || node.type === 'directive' || node.type === 'cdata') return '';
  if (isSkipped(node)) return '';
  let out = '';
  for (const c of node.children || []) out += rawText(c) + ' ';
  return out;
}

/**
 * Flatten the body into an ordered token stream:
 *   {kind:'heading', level, text, node} | {kind:'text', text, inP}
 * Headings' own text is not duplicated into text tokens.
 */
function flattenTokens(node, inP, tokens) {
  if (!node) return;
  if (node.type === 'text') {
    if (node.data && node.data.trim()) tokens.push({ kind: 'text', text: node.data, inP });
    return;
  }
  if (node.type === 'comment' || node.type === 'directive' || node.type === 'cdata') return;
  if (isSkipped(node)) return;
  const name = tagName(node);
  const hm = /^h([1-6])$/.exec(name);
  if (hm) {
    tokens.push({
      kind: 'heading',
      level: Number(hm[1]),
      text: collapse(rawText(node)),
      node,
    });
    return;
  }
  const nowInP = inP || name === 'p';
  for (const c of node.children || []) flattenTokens(c, nowInP, tokens);
}

function bodyTokens($) {
  const tokens = [];
  const body = $('body').get(0) || $.root().get(0);
  if (body) flattenTokens(body, false, tokens);
  return tokens;
}

function textFromTokens(tokens) {
  return collapse(tokens.map((t) => t.text).join(' '));
}

function normalizeAbs(raw, base) {
  try {
    const u = new URL(raw, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
}

function hostNoWww(h) {
  return String(h || '').toLowerCase().replace(/^www\./, '');
}

function linkPosition(node) {
  let cur = node ? node.parent : null;
  let guard = 0;
  while (cur && cur.type !== 'root' && guard++ < 200) {
    const n = tagName(cur);
    if (n === 'nav') return 'nav';
    if (n === 'header') return 'header';
    if (n === 'footer') return 'footer';
    if (n === 'aside') return 'aside';
    cur = cur.parent;
  }
  return 'content';
}

/** Deepest/last <p> text inside a node (for table precededByText). */
function lastParagraphText(node) {
  if (!node || node.type === 'comment') return null;
  if (node.type === 'text') return null;
  if (isSkipped(node)) return null;
  const name = tagName(node);
  if (name === 'table') return null;
  if (name === 'p') {
    const t = collapse(rawText(node));
    return t || null;
  }
  const kids = node.children || [];
  for (let i = kids.length - 1; i >= 0; i--) {
    const t = lastParagraphText(kids[i]);
    if (t) return t;
  }
  return null;
}

function precedingParagraphText(tableNode) {
  let node = tableNode;
  let guard = 0;
  while (node && node.type !== 'root' && guard++ < 500) {
    let sib = node.prev;
    while (sib) {
      const t = lastParagraphText(sib);
      if (t) return t;
      sib = sib.prev;
    }
    node = node.parent;
    if (node && (tagName(node) === 'html' || node.type === 'root')) break;
  }
  return null;
}

function emptyDoc(url) {
  return {
    url: String(url || ''),
    title: null,
    metaDescription: null,
    metaRobots: null,
    xRobotsTag: null,
    canonical: null,
    canonicalCount: 0,
    h1: [],
    headings: [],
    lang: null,
    dir: null,
    hreflang: [],
    links: [],
    images: [],
    scripts: [],
    stylesheets: [],
    jsonLd: [],
    microdataTypes: [],
    rdfaTypes: [],
    openGraph: {},
    text: '',
    wordCount: 0,
    paragraphs: [],
    tables: [],
    semantics: { main: false, article: false, nav: false, header: false, footer: false },
    breadcrumbHtml: false,
    telLinks: [],
    mailtoLinks: [],
    waLinks: [],
    forms: [],
    iframes: [],
    mixedContentCandidates: [],
    hasViewportMeta: false,
    viewportContent: null,
    favicons: [],
    htmlBytes: 0,
    napCandidates: { phones: [], addressesText: [] },
    headingAnswers: [],
    fold: { h1Present: false, ctaPresent: false, telPresent: false },
  };
}

export function parsePage(url, html) {
  let pageUrl = String(url || '');
  try {
    const u = new URL(pageUrl);
    u.hash = '';
    pageUrl = u.href;
  } catch {
    /* keep as-is */
  }
  const doc = emptyDoc(pageUrl);
  if (typeof html !== 'string' || !html.trim()) return doc;

  try {
    const $ = cheerio.load(html);
    doc.htmlBytes = Buffer.byteLength(html, 'utf8');

    let pageProtocol = 'https:';
    let pageHost = '';
    try {
      const u = new URL(pageUrl);
      pageProtocol = u.protocol;
      pageHost = hostNoWww(u.hostname);
    } catch {
      /* relative resolution falls back below */
    }

    // <base href> affects relative URL resolution.
    let base = pageUrl;
    const baseHref = $('base[href]').first().attr('href');
    if (baseHref) {
      const b = normalizeAbs(baseHref, pageUrl);
      if (b) base = b;
    }
    const abs = (raw) => (raw == null ? null : normalizeAbs(String(raw).trim(), base));

    // --- head basics -----------------------------------------------------
    const titleEl = $('head title').first().length ? $('head title').first() : $('title').first();
    if (titleEl.length) {
      const t = collapse(titleEl.text());
      doc.title = { text: t, length: t.length };
    }

    const metaDesc = $('meta').filter((i, el) => {
      const n = ($(el).attr('name') || '').toLowerCase();
      return n === 'description';
    }).first();
    if (metaDesc.length) {
      const t = collapse(metaDesc.attr('content') || '');
      doc.metaDescription = { text: t, length: t.length };
    }

    const metaRobots = $('meta').filter((i, el) => {
      const n = ($(el).attr('name') || '').toLowerCase();
      return n === 'robots';
    }).first();
    if (metaRobots.length) {
      const content = collapse(metaRobots.attr('content') || '');
      doc.metaRobots = {
        content,
        noindex: /\bnoindex\b/i.test(content),
        nofollow: /\bnofollow\b/i.test(content),
      };
    }

    const canonicalAll = $('link').filter((i, el) => {
      const rel = ($(el).attr('rel') || '').toLowerCase();
      return /(^|\s)canonical(\s|$)/.test(rel);
    });
    doc.canonicalCount = canonicalAll.length;
    let canonEl = null;
    canonicalAll.each((i, el) => {
      if (canonEl) return;
      let cur = el.parent;
      let inHead = false;
      while (cur) {
        if (tagName(cur) === 'head') {
          inHead = true;
          break;
        }
        cur = cur.parent;
      }
      if (inHead) canonEl = el;
    });
    if (!canonEl && canonicalAll.length) canonEl = canonicalAll.get(0);
    if (canonEl) {
      const href = $(canonEl).attr('href') || '';
      doc.canonical = { href, absolute: abs(href) };
    }

    doc.lang = $('html').attr('lang') || null;
    doc.dir = $('html').attr('dir') || null;

    $('link').each((i, el) => {
      const rel = ($(el).attr('rel') || '').toLowerCase();
      const hreflang = $(el).attr('hreflang');
      if (/(^|\s)alternate(\s|$)/.test(rel) && hreflang) {
        doc.hreflang.push({ lang: hreflang, href: abs($(el).attr('href') || '') });
      }
      if (/icon/.test(rel)) {
        const h = abs($(el).attr('href') || '');
        if (h) doc.favicons.push(h);
      }
      if (/(^|\s)stylesheet(\s|$)/.test(rel)) {
        doc.stylesheets.push({ href: abs($(el).attr('href') || ''), media: $(el).attr('media') || null });
      }
    });

    const viewport = $('meta').filter((i, el) => (($(el).attr('name') || '').toLowerCase() === 'viewport')).first();
    doc.hasViewportMeta = viewport.length > 0;
    doc.viewportContent = viewport.length ? viewport.attr('content') || null : null;

    $('meta[property]').each((i, el) => {
      const prop = $(el).attr('property') || '';
      if (/^og:/i.test(prop) && !(prop in doc.openGraph)) {
        doc.openGraph[prop] = $(el).attr('content') || '';
      }
    });

    // --- headings --------------------------------------------------------
    $('h1, h2, h3, h4, h5, h6').each((i, el) => {
      const level = Number(tagName(el).slice(1));
      const text = collapse(rawText(el));
      doc.headings.push({ level, text, id: $(el).attr('id') || null });
      if (level === 1) doc.h1.push({ text });
    });

    // --- links -----------------------------------------------------------
    $('a[href]').each((i, el) => {
      const raw = String($(el).attr('href') || '').trim();
      if (!raw) return;
      const lower = raw.toLowerCase();
      if (lower.startsWith('tel:')) {
        doc.telLinks.push(raw);
        return;
      }
      if (lower.startsWith('mailto:')) {
        doc.mailtoLinks.push(raw);
        return;
      }
      if (lower.startsWith('whatsapp:') || /(^|\/\/)(www\.)?(wa\.me|api\.whatsapp\.com)\//i.test(raw)) {
        doc.waLinks.push(raw);
        return;
      }
      if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('sms:') || lower.startsWith('#')) {
        return;
      }
      const href = abs(raw);
      if (!href) return;
      if (doc.links.length >= 3000) return;
      let internal = false;
      try {
        internal = hostNoWww(new URL(href).hostname) === pageHost && pageHost !== '';
      } catch {
        internal = false;
      }
      const rel = $(el).attr('rel') || null;
      doc.links.push({
        href,
        raw,
        text: collapse(rawText(el)).slice(0, 300),
        rel,
        nofollow: rel ? /\bnofollow\b/i.test(rel) : false,
        internal,
        position: linkPosition(el),
      });
    });

    // --- images ----------------------------------------------------------
    $('img').each((i, el) => {
      if (doc.images.length >= 1000) return;
      const attrs = el.attribs || {};
      doc.images.push({
        src: abs(attrs.src || attrs['data-src'] || null),
        alt: 'alt' in attrs ? attrs.alt : null,
        width: attrs.width != null ? attrs.width : null,
        height: attrs.height != null ? attrs.height : null,
        loading: attrs.loading || null,
        fetchpriority: attrs.fetchpriority || null,
        srcset: attrs.srcset || null,
        sizes: attrs.sizes || null,
      });
    });

    // --- scripts + JSON-LD ----------------------------------------------
    $('script').each((i, el) => {
      const attrs = el.attribs || {};
      const type = attrs.type || null;
      const inlineText = $(el).text() || '';
      if (type && /application\/ld\+json/i.test(type)) {
        const raw = inlineText.trim();
        let parsed = null;
        let error = null;
        try {
          parsed = JSON.parse(raw);
        } catch (e) {
          error = String((e && e.message) || e);
        }
        doc.jsonLd.push({ raw, parsed, error });
      }
      if (doc.scripts.length >= 500) return;
      const src = attrs.src ? abs(attrs.src) : null;
      doc.scripts.push({
        src,
        inline: !attrs.src,
        bytes: attrs.src ? 0 : Buffer.byteLength(inlineText, 'utf8'),
        type,
        async: 'async' in attrs,
        defer: 'defer' in attrs,
      });
    });

    // --- microdata / RDFa ------------------------------------------------
    const micro = new Set();
    $('[itemtype]').each((i, el) => {
      for (const t of String($(el).attr('itemtype') || '').split(/\s+/)) {
        if (t.trim()) micro.add(t.trim());
      }
    });
    doc.microdataTypes = [...micro];
    const rdfa = new Set();
    $('[typeof]').each((i, el) => {
      for (const t of String($(el).attr('typeof') || '').split(/\s+/)) {
        if (t.trim()) rdfa.add(t.trim());
      }
    });
    doc.rdfaTypes = [...rdfa];

    // --- visible text / paragraphs / heading answers ---------------------
    const tokens = bodyTokens($);
    doc.text = textFromTokens(tokens);
    doc.wordCount = wordsOf(doc.text).length;

    $('p, li').each((i, el) => {
      if (doc.paragraphs.length >= 5000) return;
      const t = collapse(rawText(el));
      if (t) doc.paragraphs.push(t);
    });

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.kind !== 'heading' || (t.level !== 2 && t.level !== 3)) continue;
      const first = [];
      let preWords = 0;
      let sawP = false;
      for (let j = i + 1; j < tokens.length; j++) {
        const u = tokens[j];
        if (u.kind === 'heading') break;
        const w = wordsOf(u.text);
        if (!w.length) continue;
        if (!sawP) {
          if (u.inP) sawP = true;
          else preWords += w.length;
        }
        if (first.length < 60) first.push(...w);
        if (first.length >= 60 && sawP) break;
      }
      doc.headingAnswers.push({
        heading: t.text,
        firstWords: first.slice(0, 60).join(' '),
        wordsToFirstText: sawP ? preWords : preWords,
      });
    }

    // --- tables ----------------------------------------------------------
    $('table').each((i, el) => {
      if (doc.tables.length >= 200) return;
      const $t = $(el);
      let headerRow = $t.find('thead tr').first();
      if (!headerRow.length) headerRow = $t.find('tr').first();
      const ths = headerRow.find('th');
      const headerCells = (ths.length ? ths : headerRow.find('td'))
        .map((j, c) => collapse(rawText(c)))
        .get();
      let cols = 0;
      const trs = $t.find('tr');
      trs.each((j, tr) => {
        const n = $(tr).children('th, td').length;
        if (n > cols) cols = n;
      });
      doc.tables.push({
        headerCells,
        rows: trs.length,
        cols,
        hasThead: $t.find('thead').length > 0,
        hasThScope: $t.find('th[scope]').length > 0,
        precededByText: precedingParagraphText(el),
      });
    });

    // --- semantics / breadcrumb ------------------------------------------
    doc.semantics = {
      main: $('main').length > 0,
      article: $('article').length > 0,
      nav: $('nav').length > 0,
      header: $('header').length > 0,
      footer: $('footer').length > 0,
    };
    let breadcrumb = false;
    $('nav').each((i, el) => {
      if (/breadcrumb/i.test($(el).attr('aria-label') || '')) breadcrumb = true;
    });
    if (!breadcrumb) {
      $('[class]').each((i, el) => {
        if (breadcrumb) return;
        if (/breadcrumb/i.test($(el).attr('class') || '')) breadcrumb = true;
      });
    }
    doc.breadcrumbHtml = breadcrumb;

    // --- forms -----------------------------------------------------------
    $('form').each((i, el) => {
      if (doc.forms.length >= 100) return;
      const $f = $(el);
      const fields = [];
      $f.find('input, select, textarea').each((j, f) => {
        if (fields.length >= 100) return;
        const a = f.attribs || {};
        const tn = tagName(f);
        fields.push({
          name: a.name || null,
          type: tn === 'input' ? a.type || 'text' : tn,
          required: 'required' in a,
          inputmode: a.inputmode || null,
          autocomplete: a.autocomplete || null,
        });
      });
      const hasRecaptchaV2 =
        $f.find('.g-recaptcha, [data-sitekey]').length > 0 ||
        $f.find('iframe').filter((j, fr) => /recaptcha/i.test($(fr).attr('src') || '')).length > 0;
      doc.forms.push({
        action: $f.attr('action') != null ? $f.attr('action') : null,
        method: ($f.attr('method') || 'get').toLowerCase(),
        fields,
        hasRecaptchaV2,
      });
    });

    // --- iframes ---------------------------------------------------------
    $('iframe').each((i, el) => {
      if (doc.iframes.length >= 100) return;
      const rawSrc = $(el).attr('src') || '';
      doc.iframes.push({
        src: abs(rawSrc),
        loading: $(el).attr('loading') || null,
        isGoogleMap: /google\.[a-z.]+\/maps|maps\.google\./i.test(rawSrc),
      });
    });

    // --- mixed content ----------------------------------------------------
    if (pageProtocol === 'https:') {
      const mixed = new Set();
      const addIfHttp = (u) => {
        if (u && /^http:\/\//i.test(String(u).trim()) && mixed.size < 100) {
          mixed.add(String(u).trim());
        }
      };
      $('img[src], script[src], iframe[src], source[src], video[src], audio[src], embed[src]').each(
        (i, el) => addIfHttp(el.attribs && el.attribs.src)
      );
      $('object[data]').each((i, el) => addIfHttp(el.attribs && el.attribs.data));
      $('link[href]').each((i, el) => {
        const rel = ($(el).attr('rel') || '').toLowerCase();
        if (/(^|\s)(stylesheet|preload|icon)(\s|$)/.test(rel) || /icon/.test(rel)) {
          addIfHttp($(el).attr('href'));
        }
      });
      $('img[srcset], source[srcset]').each((i, el) => {
        const srcset = $(el).attr('srcset') || '';
        for (const part of srcset.split(',')) {
          addIfHttp(part.trim().split(/\s+/)[0]);
        }
      });
      doc.mixedContentCandidates = [...mixed];
    }

    // --- NAP candidates ---------------------------------------------------
    const footerText = collapse(
      $('footer')
        .map((i, el) => rawText(el))
        .get()
        .join(' ')
    );
    const phoneSource = `${footerText} ${doc.text}`.slice(0, 200000);
    const phoneRe = /(?:\+|00)?[0-9(][0-9()\s.\/-]{5,20}[0-9]/g;
    const phoneSeen = new Set();
    const phones = [];
    for (const href of doc.telLinks) {
      let v = href.replace(/^tel:/i, '');
      try {
        v = decodeURIComponent(v);
      } catch {
        /* keep raw */
      }
      const digits = v.replace(/\D/g, '');
      if (digits.length >= 7 && digits.length <= 16 && !phoneSeen.has(digits)) {
        phoneSeen.add(digits);
        phones.push(collapse(v));
      }
    }
    const phoneMatches = phoneSource.match(phoneRe) || [];
    for (const m of phoneMatches) {
      if (phones.length >= 20) break;
      const digits = m.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 16) continue;
      if (phoneSeen.has(digits)) continue;
      phoneSeen.add(digits);
      phones.push(collapse(m));
    }
    doc.napCandidates.phones = phones;

    const addressCandidates = [];
    const pushAddr = (t) => {
      const text = collapse(t);
      if (text.length < 8 || text.length > 300) return;
      if (!/\d/.test(text)) return;
      if (!STREETISH_RE.test(text)) return;
      addressCandidates.push(text);
    };
    $('footer')
      .find('p, li, div, span, address')
      .each((i, el) => pushAddr(rawText(el)));
    $('address').each((i, el) => pushAddr(rawText(el)));
    // Prefer the most specific (shortest) blocks; drop wrappers that merely
    // contain an already-kept block.
    addressCandidates.sort((a, b) => a.length - b.length);
    const addresses = [];
    for (const t of addressCandidates) {
      if (addresses.length >= 10) break;
      if (addresses.some((kept) => t.includes(kept) || kept === t)) continue;
      addresses.push(t);
    }
    doc.napCandidates.addressesText = addresses;

    // --- fold heuristic (first 40% of body markup) ------------------------
    const bodyHtml = $('body').html() || html;
    const slice = bodyHtml.slice(0, Math.floor(bodyHtml.length * 0.4));
    const sliceText = collapse(slice.replace(/<[^>]*>/g, ' '));
    const telInSlice = /href=["']tel:/i.test(slice);
    doc.fold = {
      h1Present: /<h1[\s>]/i.test(slice),
      telPresent: telInSlice,
      ctaPresent:
        telInSlice ||
        /<button\b/i.test(slice) ||
        /<form\b/i.test(slice) ||
        /href=["'][^"']*(wa\.me|api\.whatsapp\.com)/i.test(slice) ||
        CTA_TEXT_RE.test(sliceText),
    };

    return doc;
  } catch {
    return emptyDoc(pageUrl);
  }
}

/** Word count of the visible text of an HTML string (used for render deltas). */
export function visibleWordCount(html) {
  if (typeof html !== 'string' || !html.trim()) return 0;
  try {
    const $ = cheerio.load(html);
    return wordsOf(textFromTokens(bodyTokens($))).length;
  } catch {
    return 0;
  }
}
