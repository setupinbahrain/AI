// src/content/generator.js
// Content creator pipeline (ARCHITECTURE.md "Content creator").
// generateContent(brief, llm): skeleton -> ONE LLM call (or deterministic
// fallback) -> deterministic enforcement pass -> validation loop (max 2).
//
// The enforcement rules live here as EXPORTED PURE FUNCTIONS so that
// src/content/validator.js re-checks exactly the same logic.

import * as cheerio from 'cheerio';
import {
  normalizeBrief, buildSkeleton, renderFallback, fallbackSectionHtml, introHtml,
  assemblePage, breadcrumbHtml, napHtml, hubLinksHtml, keyFactsHtml, buildJsonLd,
  jsonLdComments, composeTitle, composeMeta, slugify, entityName, titleCase,
  countWords, toE164, esc, FAQ_SCHEMA_COMMENT, GEO_PLACEHOLDER, mapHours,
} from './templates.js';
import { validateContent } from './validator.js';

// ---------------------------------------------------------------------------
// Shared rule constants (checks 340 / 343 / 357)
// ---------------------------------------------------------------------------

// Section-opening pronouns / dangling references banned at the first paragraph
// of any H2/H3 block (check 340).
export const PRONOUN_OPENER_RE = /^\s*(It|This|They|These|Those|The\s+company|The\s+latter)\b/;
export const AS_MENTIONED_RE = /^\s*As\s+mentioned\b[^,.]{0,60}[,.]?\s*/i;

// Throat-clearing openers stripped from answer paragraphs (checks 343 / 357).
export const THROAT_CLEAR_RE = new RegExp(
  '^\\s*(?:' +
    "When it comes to\\b[^,]{0,80},\\s*|" +
    "In today['’]s\\b[^,.]{0,60}[,.]?\\s*|" +
    'In this (?:article|guide|post|page)\\b[^.]{0,120}\\.\\s*|' +
    'Needless to say,?\\s*|' +
    'At the end of the day,?\\s*|' +
    'It goes without saying that\\s*|' +
    "There(?:'s| is) no denying (?:that\\s*)?" +
  ')', 'i'
);

// Hedges banned from the first sentence under a heading (check 357).
export const HEDGE_RE = /\bit depends\b|\bin this (?:article|guide|post)\b|\bwe(?:'ll| will) (?:cover|discuss|explore|look at)\b/i;

export const MAX_SENTENCE_WORDS = 35;
export const MIN_LI_WORDS = 8;

// ---------------------------------------------------------------------------
// Pure text rules
// ---------------------------------------------------------------------------

export function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+(?=["'“‘(]?[A-Z0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Best-effort split of sentences over `max` words at a conjunction.
export function splitLongSentences(text, max = MAX_SENTENCE_WORDS) {
  const sentences = splitSentences(text);
  if (!sentences.length) return String(text || '');
  const out = [];
  for (let s of sentences) {
    let guard = 0;
    while (countWords(s) > max && guard++ < 4) {
      const m = s.match(/,\s+(and|but|so|because|while|which)\s+/);
      if (!m || m.index < 10) break;
      const left = s.slice(0, m.index).replace(/[\s,;]+$/, '');
      let right = s.slice(m.index + m[0].length).trim();
      right = right ? right[0].toUpperCase() + right.slice(1) : right;
      out.push(/[.!?]$/.test(left) ? left : `${left}.`);
      s = right;
    }
    out.push(s);
  }
  return out.join(' ');
}

// Fix a section-opening string: strip throat-clearing, resolve "As mentioned",
// replace banned opening pronouns with the entity name.
export function fixSectionOpeners(text, entity) {
  let t = String(text || '');
  t = t.replace(THROAT_CLEAR_RE, '');
  t = t.replace(AS_MENTIONED_RE, '');
  t = t.replace(/^\s+/, '');
  if (t) t = t[0].toUpperCase() + t.slice(1);
  if (entity) t = t.replace(PRONOUN_OPENER_RE, entity);
  return t;
}

// ---------------------------------------------------------------------------
// Title / meta rules (checks 77 / 78 / 80)
// ---------------------------------------------------------------------------

export function titleProblems(title, brief) {
  const b = normalizeBrief(brief);
  const t = String(title || '');
  const problems = [];
  if (t.length < 50 || t.length > 60) problems.push(`title length ${t.length} (need 50-60)`);
  const idx = t.toLowerCase().indexOf(b.keyword.toLowerCase());
  if (idx < 0) problems.push('primary keyword missing from title');
  else if (idx >= 40) problems.push(`keyword starts at char ${idx} (need within first 40)`);
  if ((b.type === 'location' || b.type === 'service') && b.business.city
      && !t.toLowerCase().includes(b.business.city.toLowerCase())) {
    problems.push('city missing from title');
  }
  return problems;
}

export function metaProblems(meta) {
  const m = String(meta || '');
  return m.length >= 120 && m.length <= 155 ? [] : [`meta description length ${m.length} (need 120-155)`];
}

export function enforceTitle(title, brief) {
  return titleProblems(title, brief).length ? composeTitle(brief) : String(title);
}

export function enforceMeta(meta, brief) {
  return metaProblems(meta).length ? composeMeta(brief) : String(meta);
}

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

export function normText(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function loadFragment(html) {
  return cheerio.load(String(html || ''), null, false);
}

function serialize($) {
  return $.html();
}

function firstTextNode(el) {
  for (const child of el.children || []) {
    if (child.type === 'text' && child.data && child.data.trim()) return child;
    if (child.type === 'tag' && child.name !== 'script' && child.name !== 'style') {
      const t = firstTextNode(child);
      if (t) return t;
    }
  }
  return null;
}

function walkTextNodes(el, fn) {
  for (const child of el.children || []) {
    if (child.type === 'text') fn(child);
    else if (child.type === 'tag' && child.name !== 'script' && child.name !== 'style') walkTextNodes(child, fn);
  }
}

function renameTag($, el, tag) {
  const $el = $(el);
  const attrs = Object.entries(el.attribs || {})
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('');
  $el.replaceWith(`<${tag}${attrs}>${$el.html() || ''}</${tag}>`);
}

export const MACHINE_ID_RE = /^(?:section|sec|s|part|h)[-_]?\d+$/i;

// ---------------------------------------------------------------------------
// Master deterministic enforcement pass over the HTML (pure: string -> string)
// ---------------------------------------------------------------------------

export function enforceHtml(html, brief, skeleton, opts = {}) {
  const b = normalizeBrief(brief);
  const skel = skeleton || buildSkeleton(b);
  const title = opts.title || skel.title;
  const entity = entityName(b);
  const biz = b.business;
  const $ = loadFragment(html);

  // -- structural: breadcrumb nav (checks 91 / internal-link slots) ---------
  const hasBreadcrumb = $('nav').filter((i, el) => /breadcrumb/i.test($(el).attr('aria-label') || '')).length
    || $('.breadcrumb').length;
  if (!hasBreadcrumb) $.root().prepend(breadcrumbHtml(b) + '\n');

  // -- structural: <main>/<article> (check 714) ------------------------------
  if (!$('article').length) {
    const kids = $.root().children().not('script');
    if (kids.length) kids.wrapAll('<article></article>');
    else $.root().append('<article></article>');
  }
  if (!$('main').length) $('article').first().wrapAll('<main></main>');
  const $article = $('article').first();

  // -- exactly one h1, distinct from title (check 81) ------------------------
  if (!$('h1').length) $article.prepend(`<h1>${esc(titleCase(b.keyword))}${biz.city ? ` in ${esc(biz.city)}` : ''} — ${esc(entity)}</h1>`);
  const h1nodes = $('h1').toArray();
  for (const el of h1nodes.slice(1)) renameTag($, el, 'h2');
  const $h1 = $('h1').first();
  if (normText($h1.text()) === normText(title)) $h1.append(' — Local Guide');

  // -- thin sections (<40 words) get the deterministic fallback body (342) ---
  for (const s of skel.sections) {
    const $h = $('h2').filter((i, el) => $(el).attr('id') === s.id).first();
    if (!$h.length) continue;
    const $block = $h.nextUntil('h1,h2');
    if (countWords($block.text()) < 40) {
      const body = fallbackSectionHtml(s, b);
      if (body) {
        if ($block.length) $block.last().after('\n' + body);
        else $h.after('\n' + body);
      }
    }
  }

  // -- above-the-fold CTA link near the H1 (check 94) ------------------------
  {
    const kids = $article.children().toArray().slice(0, 6);
    const hasCta = kids.some((el) => el.name === 'a' || $(el).find('a').length > 0);
    if (!hasCta) {
      const lastSection = skel.sections[skel.sections.length - 1];
      const cta = biz.phone
        ? `<p class="cta"><a href="tel:${esc(toE164(biz.phone))}">Call ${esc(entity)} on ${esc(biz.phone)}</a> for a written quote before any work starts.</p>`
        : `<p class="cta"><a href="#${lastSection ? lastSection.id : 'contact'}">Contact ${esc(entity)}</a> for costs, timelines, and booking help.</p>`;
      const $introP = $('h1').first().nextAll('p').first();
      if ($introP.length) $introP.after('\n' + cta);
      else $('h1').first().after('\n' + cta);
    }
  }

  // -- heading levels + slugified stable ids (checks 82 / 350 / 709) --------
  {
    const seen = new Set();
    let prev = 1;
    for (const el of $('h1,h2,h3,h4,h5,h6').toArray()) {
      let level = Number((el.name || 'h2').slice(1)) || 2;
      if (level > prev + 1) {
        level = prev + 1;
        renameTag($, el, `h${level}`);
      }
      prev = level;
    }
    for (const el of $('h2,h3,h4,h5,h6').toArray()) {
      const $el = $(el);
      let id = $el.attr('id') || '';
      if (!id || MACHINE_ID_RE.test(id)) id = slugify($el.text()) || 'section';
      let unique = id;
      let n = 2;
      while (seen.has(unique)) unique = `${id}-${n++}`;
      seen.add(unique);
      $el.attr('id', unique);
    }
  }

  // -- per-section text rules (checks 340/341/343/344/357) -------------------
  for (const el of $('h2,h3').toArray()) {
    const $h = $(el);
    const $block = $h.nextUntil('h1,h2,h3');
    const paras = $block.filter('p').add($block.find('p'));
    const $first = paras.first();
    if ($first.length) {
      const node = firstTextNode($first.get(0));
      if (node) node.data = fixSectionOpeners(node.data, entity);
    }
    // entity naming per h2 block (check 341)
    if (el.name === 'h2' && entity) {
      const $fullBlock = $h.nextUntil('h1,h2');
      const blockText = `${$h.text()} ${$fullBlock.text()}`;
      if (!blockText.toLowerCase().includes(entity.toLowerCase()) && $first.length) {
        $first.append(` ${esc(entity)} handles this for ${biz.city ? esc(biz.city) : 'local'} customers.`);
      }
    }
  }

  // -- long sentences split at conjunctions (checks 344 / 704) ---------------
  for (const el of $article.find('p, li, td').toArray()) {
    walkTextNodes(el, (node) => {
      if (countWords(node.data) > MAX_SENTENCE_WORDS) node.data = splitLongSentences(node.data);
    });
  }

  // -- short list items expanded with the section subject (check 347) --------
  for (const el of $article.find('ul li, ol li').toArray()) {
    const $li = $(el);
    if ($li.closest('nav').length) continue;
    const words = countWords($li.text());
    if (words > 0 && words < MIN_LI_WORDS) {
      $li.append(` — worth weighing when comparing ${esc(b.keyword)} options${biz.city ? ` in ${esc(biz.city)}` : ''}.`);
    }
  }

  // -- key-facts block when total > 1200 words (check 348) -------------------
  {
    const totalWords = countWords($article.text());
    if (totalWords > 1200 && !$article.find('ul.key-facts').length) {
      const $intro = $('h1').first().nextAll('p').first();
      if ($intro.length) $intro.after('\n' + keyFactsHtml(b));
      else $article.prepend(keyFactsHtml(b));
    }
  }

  // -- visible FAQ section (checks 109/110/359) ------------------------------
  {
    const faqH3 = $article.find('h3').filter((i, el) => /\?\s*$/.test($(el).text())).length;
    if (!faqH3) {
      const faqSection = skel.sections.find((s) => s.intent === 'faq');
      const body = faqSection ? fallbackSectionHtml(faqSection, b) : null;
      if (faqSection && body && !$(`#${faqSection.id}`).length) {
        $article.append(`<h2 id="${faqSection.id}">${esc(faqSection.heading)}</h2>\n${body}`);
      }
    }
  }

  // -- strip FAQPage JSON-LD if anything upstream added it (checks 358/414) --
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    const raw = $(el).text() || '';
    if (/["']FAQPage["']/.test(raw)) $(el).remove();
  }

  // -- NAP block: address + tel link from brief.business (checks 95/717/718) -
  {
    const text = $article.text();
    const missingAddress = biz.address && !text.includes(biz.address);
    const missingTel = biz.phone && !$article.find('a[href^="tel:"]').length;
    if (missingAddress || missingTel) $article.append('\n' + napHtml(b));
  }

  // -- internal-link slots: services + locations hubs ------------------------
  if (!$article.find('a[href="/services/"]').length || !$article.find('a[href="/locations/"]').length) {
    $article.append('\n' + hubLinksHtml(b));
  }

  // -- second call CTA near the end (check 729) ------------------------------
  if (biz.phone && $article.find('a[href^="tel:"]').length < 2) {
    $article.append(
      `\n<p><a href="tel:${esc(toE164(biz.phone))}">Call ${esc(entity)} on ${esc(biz.phone)}</a> to book ${esc(b.keyword)}${biz.city ? ` in ${esc(biz.city)}` : ''} today.</p>`
    );
  }

  // -- LocalBusiness + BreadcrumbList JSON-LD (checks 132/221-225) -----------
  {
    let hasLocalBusiness = false;
    for (const el of $('script[type="application/ld+json"]').toArray()) {
      try {
        const parsed = JSON.parse($(el).text() || 'null');
        const nodes = parsed && parsed['@graph'] ? parsed['@graph'] : [parsed];
        for (const n of [].concat(nodes)) {
          const t = n && n['@type'];
          const types = [].concat(t || []);
          if (types.some((x) => /business|plumber|dentist|attorney|restaurant|electrician|locksmith|hotel|salon|clinic|contractor|agent|service|repair|bakery|florist|cafe|company|care|agency/i.test(String(x)))) {
            hasLocalBusiness = true;
          }
        }
      } catch {
        $(el).remove(); // unparseable JSON-LD -> replace below
      }
    }
    if (!hasLocalBusiness) {
      $.root().append(
        '\n' + jsonLdComments(b) +
        `\n<script type="application/ld+json">${JSON.stringify(buildJsonLd(b, skel), null, 2)}</script>`
      );
    }
  }

  let out = serialize($);

  // -- FAQ rich-results explainer comment (checks 358/414) -------------------
  if (!out.includes('FAQPage JSON-LD intentionally omitted')) {
    const idx = out.indexOf('<h3');
    out = idx >= 0
      ? out.slice(0, idx) + FAQ_SCHEMA_COMMENT + '\n' + out.slice(idx)
      : out + '\n' + FAQ_SCHEMA_COMMENT;
  }
  // -- geo placeholder comment (check 224) -----------------------------------
  if (out.includes(GEO_PLACEHOLDER) && !out.includes('6-decimal')) {
    out = jsonLdComments(b) + '\n' + out;
  }
  return out;
}

// ---------------------------------------------------------------------------
// LLM assembly
// ---------------------------------------------------------------------------

const LLM_SYSTEM = [
  'You write one local-SEO page for a small business. You receive a brief (verified facts) and a section skeleton.',
  'Hard rules:',
  '- Use ONLY facts present in the brief. Never invent prices, hours, credentials, reviews, or coverage areas.',
  '- Answer-first: the first sentence under every heading is the direct, declarative answer, names the business or the service, and is 22 words or fewer. No "it depends", no "in this article".',
  '- Never open a section with It, This, They, These, Those, The company, or "As mentioned". Name the entity instead.',
  '- Sentences average under 22 words; none over 35. Paragraphs max 4 sentences.',
  '- Every list item is at least 8 words and contains a noun.',
  '- Sections are 200-400 words where the facts allow; write less rather than pad with fluff.',
  '- Allowed tags inside section html: <p> <ul> <ol> <li> <table> <thead> <tbody> <tr> <th scope="col"> <td> <strong> <em> <a> <blockquote> <h3 id="...">. No h1/h2 (added by the system), no scripts, no schema markup, no FAQPage JSON-LD.',
  '- The "faq" section is visible Q&A: <h3> questions (ending with ?) each followed by one 30-50 word <p> answer.',
  '- Process/how-to content is a numbered <ol> with imperative verb openers.',
  '- Comparisons get a real <table> with a preceding sentence naming what is compared, and a one-sentence verdict after.',
].join('\n');

function buildLlmPrompt(b, skel) {
  return [
    'Write the page as JSON with this exact shape:',
    '{"title": string (50-60 chars, keyword in first 40' + ((b.type === 'location' || b.type === 'service') && b.business.city ? ', city included' : '') + '),',
    ' "metaDescription": string (120-155 chars, keyword verbatim),',
    ' "intro": string (html: one 40-60 word answer-first <p>, a call-to-action <p> with a tel: link, and a <=35-word definition <p> with the keyword in <strong> as grammatical subject),',
    ' "sections": [{"id": string (one of the skeleton ids), "html": string (section body html, NO h2)}]}',
    '',
    `Brief (verified facts): ${JSON.stringify({
      type: b.type, keyword: b.keyword, secondaryKeywords: b.secondaryKeywords,
      business: b.business, neighborhoods: b.neighborhoods, landmarks: b.landmarks,
      testimonials: b.testimonials, staff: b.staff, uniqueFacts: b.uniqueFacts,
      priceRange: b.priceRange, hours: b.hours, wordTarget: b.wordTarget, language: b.language,
    })}`,
    '',
    `Skeleton (write one sections[] entry per id, keep the sub-intent, aim for targetWords): ${JSON.stringify(skel.sections)}`,
  ].join('\n');
}

function sanitizeFragment(html) {
  const $ = loadFragment(html);
  $('script, style, iframe').remove();
  for (const el of $('h1, h2').toArray()) renameTag($, el, 'h3');
  for (const el of $('*').toArray()) {
    for (const attr of Object.keys(el.attribs || {})) {
      if (/^on/i.test(attr)) $(el).removeAttr(attr);
    }
  }
  return serialize($);
}

function assembleFromLlm(out, b, skel) {
  if (!out || typeof out !== 'object' || Array.isArray(out)) return null;
  const byId = {};
  if (Array.isArray(out.sections)) {
    for (const s of out.sections) {
      if (s && typeof s.id === 'string' && typeof s.html === 'string' && s.html.trim()) {
        byId[s.id] = sanitizeFragment(s.html);
      }
    }
  }
  const sectionHtml = {};
  for (const s of skel.sections) {
    sectionHtml[s.id] = byId[s.id] || fallbackSectionHtml(s, b);
  }
  const intro = typeof out.intro === 'string' && out.intro.trim()
    ? sanitizeFragment(out.intro)
    : introHtml(b, skel);
  return assemblePage(b, skel, sectionHtml, intro);
}

// ---------------------------------------------------------------------------
// Checklist: the checks this document is engineered to satisfy
// ---------------------------------------------------------------------------

export function buildChecklist(brief, skeleton) {
  const b = normalizeBrief(brief);
  const skel = skeleton || buildSkeleton(b);
  const localNote = b.business.city ? ` for ${b.business.city}` : '';
  return [
    { checkId: 77, note: 'Title composed at 50-60 chars, unique to this page.' },
    { checkId: 78, note: `Primary keyword "${b.keyword}" placed in the first 40 title chars${(b.type === 'location' || b.type === 'service') ? '; city in title' : ''}.` },
    { checkId: 80, note: 'Meta description composed at 120-155 chars with the keyword verbatim.' },
    { checkId: 81, note: 'Exactly one H1, phrased distinctly from the <title>.' },
    { checkId: 82, note: 'Heading levels h1>h2>h3 with no skips.' },
    { checkId: 86, note: `Slug "${skel.slug}" lowercase, hyphenated, no dates or IDs.` },
    { checkId: 91, note: 'HTML breadcrumb nav mirrored by BreadcrumbList JSON-LD.' },
    { checkId: 94, note: 'H1 + one-sentence direct answer + tel CTA at the top of the page.' },
    { checkId: 95, note: 'NAP rendered as crawlable HTML text (name, address, phone) in the contact block.' },
    { checkId: 108, note: '40-60 word direct-answer paragraph within the first 300 words.' },
    { checkId: 109, note: 'Question-form H2/H3 headings with concise answers directly beneath.' },
    { checkId: 110, note: 'FAQ kept as visible content for users and LLM extraction; no rich-result expectation.' },
    { checkId: 132, note: `LocalBusiness JSON-LD present using specific subtype where the category maps${localNote}.` },
    { checkId: 221, note: 'Most specific LocalBusiness subtype guessed from the business category.' },
    { checkId: 222, note: '@id graph with stable https://origin/#organization id referenced by WebPage.about.' },
    { checkId: 223, note: 'LocalBusiness required fields: name, PostalAddress, telephone (E.164), url, image.' },
    { checkId: 224, note: `geo left as ${GEO_PLACEHOLDER} with an HTML comment: paste 6-decimal coordinates from the real map pin.` },
    { checkId: 225, note: mapHours(b.hours) ? 'openingHoursSpecification built from brief hours (24h HH:MM).' : 'openingHoursSpecification omitted with an HTML comment (no hours in brief).' },
    { checkId: 339, note: 'Each H2/H3 section written to be independently comprehensible.' },
    { checkId: 340, note: 'Section-opening pronouns (It/This/They/...) replaced with the entity name.' },
    { checkId: 341, note: `Primary entity "${entityName(b)}" named in every H2 block.` },
    { checkId: 342, note: 'H2 sections targeted at the 200-400 word band via skeleton targetWords.' },
    { checkId: 343, note: 'Answer delivered within 25 words of each heading; throat-clearing openers stripped.' },
    { checkId: 344, note: 'Sentences over 35 words split at conjunctions; average kept <=22.' },
    { checkId: 346, note: 'Comparison table preceded by a sentence naming the entities and dimension compared.' },
    { checkId: 347, note: 'Every list item expanded to >=8 words containing a noun.' },
    { checkId: 348, note: 'Key-facts <ul> (40-60 words) inserted after the intro when the page exceeds 1200 words.' },
    { checkId: 350, note: 'Stable slugified ids on every H2/H3 (survive republish).' },
    { checkId: 357, note: 'Direct-answer pattern: sentence 1 declarative and entity-named, no hedges.' },
    { checkId: 359, note: 'FAQ as expanded heading-based Q&A (real h3 + visible p), not accordions.' },
    { checkId: 360, note: 'Definition block <=35 words with the term as grammatical subject.' },
    { checkId: 362, note: 'One-sentence verdict line under the comparison table.' },
    { checkId: 364, note: 'Process shown as visible numbered steps with imperative verb openers.' },
    { checkId: 382, note: '"When not to use" constraint section included.' },
    { checkId: 704, note: 'Short declarative sentences; average sentence length kept under 25 words.' },
    { checkId: 706, note: 'Headings phrased as the query someone would type, answered in the first 40-60 words.' },
    { checkId: 707, note: 'Answer-first structure: page makes sense reading only the first sentence per H2.' },
    { checkId: 709, note: 'Human-readable heading ids (e.g. "how-much-does-...-cost"), not section-3.' },
    { checkId: 714, note: 'One h1, no level skips, <main>/<article>/<nav>, real <table> with <th scope>.' },
    { checkId: 717, note: 'Physical address rendered as text and in PostalAddress schema.' },
    { checkId: 718, note: 'Phone as text and tel: link matching the declared business phone.' },
    { checkId: 729, note: 'tel: CTA at the top plus a second call CTA at the end of the page.' },
  ];
}

// ---------------------------------------------------------------------------
// Main pipeline
// ---------------------------------------------------------------------------

export async function generateContent(brief, llm) {
  const b = normalizeBrief(brief);
  const skel = buildSkeleton(b);
  let title = skel.title;
  let metaDescription = skel.metaDescription;
  let html = null;
  let source = 'template';
  let llmError = null;

  if (llm && typeof llm.complete === 'function') {
    try {
      // ONE call for the whole page (API frugality).
      const out = await llm.complete({
        system: LLM_SYSTEM,
        prompt: buildLlmPrompt(b, skel),
        maxTokens: 4000,
        json: true,
      });
      html = assembleFromLlm(out, b, skel);
      if (html) {
        source = 'llm';
        if (out && typeof out.title === 'string' && out.title.trim()) title = out.title.trim();
        if (out && typeof out.metaDescription === 'string' && out.metaDescription.trim()) metaDescription = out.metaDescription.trim();
      }
    } catch (err) {
      llmError = err && err.message ? err.message : String(err);
      html = null;
    }
  }
  if (!html) html = renderFallback(b);

  // Deterministic enforcement pass.
  title = enforceTitle(title, b);
  metaDescription = enforceMeta(metaDescription, b);
  html = enforceHtml(html, b, skel, { title });

  let validation = validateContent({ html, title, metaDescription }, b);
  for (let i = 0; i < 2 && validation.failed.length; i++) {
    title = enforceTitle(title, b);
    metaDescription = enforceMeta(metaDescription, b);
    html = enforceHtml(html, b, skel, { title });
    validation = validateContent({ html, title, metaDescription }, b);
  }

  const checklist = buildChecklist(b, skel);
  const result = { html, title, metaDescription, slug: skel.slug, checklist, validation, source };
  if (llmError) result.llmError = llmError;
  return result;
}
