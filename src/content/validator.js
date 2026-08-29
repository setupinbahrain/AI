// src/content/validator.js
// validateContent({html, title, metaDescription}, brief) -> ValidationReport
//   { passed:[checkId], failed:[{checkId, note}], warnings:[{checkId, note}] }
//
// Self-contained: parses with cheerio directly (no crawler imports) and
// re-checks every enforcement rule from src/content/generator.js, tying each
// rule to its master-checklist id.

import * as cheerio from 'cheerio';
import {
  normalizeBrief, countWords, entityName, guessSubtype, KNOWN_SUBTYPES,
  GEO_PLACEHOLDER, toE164, mapHours,
} from './templates.js';
import {
  titleProblems, metaProblems, splitSentences, normText,
  PRONOUN_OPENER_RE, AS_MENTIONED_RE, HEDGE_RE, MACHINE_ID_RE,
  MAX_SENTENCE_WORDS, MIN_LI_WORDS,
} from './generator.js';

export function validateContent(doc = {}, brief) {
  const { html = '', title = '', metaDescription = '' } = doc || {};
  const b = normalizeBrief(brief);
  const biz = b.business;
  const entity = entityName(b);

  const passedSet = new Set();
  const failed = [];
  const warnings = [];
  const pass = (id) => passedSet.add(id);
  const fail = (id, note) => { passedSet.delete(id); failed.push({ checkId: id, note }); };
  const warn = (id, note) => { warnings.push({ checkId: id, note }); passedSet.add(id); };
  const failedIds = () => new Set(failed.map((f) => f.checkId));

  // ---- title (77 / 78) -----------------------------------------------------
  {
    const problems = titleProblems(title, b);
    const lenProblem = problems.find((p) => p.startsWith('title length'));
    const kwProblems = problems.filter((p) => !p.startsWith('title length'));
    if (lenProblem) fail(77, lenProblem); else pass(77);
    if (kwProblems.length) fail(78, kwProblems.join('; ')); else pass(78);
  }

  // ---- meta (80) -----------------------------------------------------------
  {
    const problems = metaProblems(metaDescription);
    if (problems.length) fail(80, problems[0]); else pass(80);
  }

  let $;
  try {
    $ = cheerio.load(String(html || ''), null, false);
  } catch (err) {
    fail(714, `HTML unparseable: ${err.message}`);
    return finalize();
  }
  const $article = $('article').length ? $('article').first() : $.root();

  // ---- one h1, distinct from title (81) ------------------------------------
  {
    const h1s = $('h1').toArray().filter((el) => $(el).text().trim());
    if (h1s.length !== 1) fail(81, `${h1s.length} non-empty <h1> elements (need exactly 1)`);
    else if (normText($(h1s[0]).text()) === normText(title)) fail(81, 'H1 identical to <title> — must be distinct');
    else pass(81);
  }

  // ---- heading levels (82) + ids (350 / 709) -------------------------------
  {
    let prev = 1;
    let skip = null;
    const missingIds = [];
    const machineIds = [];
    const seenIds = new Map();
    for (const el of $('h1,h2,h3,h4,h5,h6').toArray()) {
      const level = Number((el.name || 'h6').slice(1)) || 6;
      if (level > prev + 1 && !skip) skip = `h${prev} followed by h${level} ("${$(el).text().trim().slice(0, 40)}")`;
      prev = level;
      if (level >= 2 && level <= 3) {
        const id = $(el).attr('id') || '';
        if (!id) missingIds.push($(el).text().trim().slice(0, 40));
        else {
          if (MACHINE_ID_RE.test(id)) machineIds.push(id);
          seenIds.set(id, (seenIds.get(id) || 0) + 1);
        }
      }
    }
    if (skip) fail(82, `Skipped heading level: ${skip}`); else pass(82);
    const dupes = [...seenIds.entries()].filter(([, n]) => n > 1).map(([id]) => id);
    if (missingIds.length) fail(350, `H2/H3 without id: ${missingIds.slice(0, 3).join(' | ')}`);
    else if (dupes.length) fail(350, `Duplicate heading ids: ${dupes.slice(0, 3).join(', ')}`);
    else pass(350);
    if (machineIds.length) warn(709, `Machine-generated ids (${machineIds.slice(0, 3).join(', ')}) — use human-readable slugs`);
    else if (!missingIds.length) pass(709);
  }

  // ---- semantics (714) -----------------------------------------------------
  {
    const problems = [];
    if (!$('main').length) problems.push('no <main>');
    if (!$('article').length) problems.push('no <article>');
    if (problems.length) fail(714, problems.join(', '));
    else pass(714);
    for (const t of $article.find('table').toArray()) {
      const $t = $(t);
      if (!$t.find('thead').length || !$t.find('th[scope]').length) {
        warn(714, 'Table without <thead>/<th scope> — harder for extractors to parse');
        break;
      }
    }
  }

  // ---- above-the-fold: h1 + direct answer + CTA (94) -----------------------
  {
    const kids = $article.children().toArray().slice(0, 6);
    const hasH1 = kids.some((el) => el.name === 'h1');
    const hasP = kids.some((el) => el.name === 'p' && countWords($(el).text()) >= 8);
    const hasCta = kids.some((el) => $(el).find('a').length || el.name === 'a');
    if (hasH1 && hasP && hasCta) pass(94);
    else fail(94, `Top of page needs H1 + answer paragraph + CTA link (h1:${hasH1} p:${hasP} cta:${hasCta})`);
  }

  // ---- NAP as crawlable text (95 / 717 / 718 / 729) ------------------------
  {
    const text = $article.text();
    const telLinks = $article.find('a[href^="tel:"]').toArray();
    const missing = [];
    if (biz.name && !text.includes(biz.name)) missing.push('business name');
    if (biz.address && !text.includes(biz.address)) missing.push('street address');
    if (biz.phone && !text.replace(/\s+/g, ' ').includes(biz.phone)) missing.push('phone as text');
    if (!biz.name && !biz.address && !biz.phone) warn(95, 'Brief has no NAP facts to verify against');
    else if (missing.length) fail(95, `NAP text missing: ${missing.join(', ')} (must be byte-identical to GBP)`);
    else pass(95);

    if (!biz.address) warn(717, 'No address in brief — add one matching GBP');
    else if (text.includes(biz.address)) pass(717);
    else fail(717, 'Physical address not rendered as crawlable text');

    if (!biz.phone) { warn(718, 'No phone in brief'); warn(729, 'No phone in brief — no tel: CTA possible'); }
    else {
      const e164 = toE164(biz.phone);
      const matching = telLinks.some((el) => {
        const href = String($(el).attr('href') || '').replace(/^tel:/, '');
        return href === e164 || href.replace(/\D/g, '') === e164.replace(/\D/g, '');
      });
      if (matching) pass(718);
      else fail(718, `No tel: link matching ${e164}`);
      if (telLinks.length >= 2) pass(729);
      else if (telLinks.length === 1) warn(729, 'Only one tel: link — add a second call CTA at the end of the page');
      else fail(729, 'No tel: links on the page');
    }
  }

  // ---- direct answer in first 300 words (108) ------------------------------
  {
    let seen = 0;
    let found = false;
    for (const el of $article.find('p').toArray()) {
      if (seen >= 300) break;
      const w = countWords($(el).text());
      if (w >= 40 && w <= 60) { found = true; break; }
      seen += w;
    }
    if (found) pass(108);
    else warn(108, 'No 40-60 word direct-answer paragraph found in the first 300 words');
  }

  // ---- question headings with answers beneath (109) ------------------------
  {
    let qa = 0;
    for (const el of $article.find('h2, h3').toArray()) {
      if (!/\?\s*$/.test($(el).text())) continue;
      const $block = $(el).nextUntil('h1,h2,h3');
      if ($block.filter('p').length || $block.find('p').length || $block.filter('ul,ol,table').length) qa++;
    }
    if (qa >= 1) pass(109);
    else fail(109, 'No question-form heading with an answer directly beneath');
  }

  // ---- visible FAQ, no FAQPage schema (110 / 359) --------------------------
  {
    const faqPairs = $article.find('h3').toArray().filter((el) => {
      if (!/\?\s*$/.test($(el).text())) return false;
      const $block = $(el).nextUntil('h1,h2,h3');
      return $block.filter('p').length || $block.find('p').length;
    });
    let faqPage = false;
    for (const el of $('script[type="application/ld+json"]').toArray()) {
      if (/["']FAQPage["']/.test($(el).text() || '')) faqPage = true;
    }
    if (faqPage) fail(110, 'FAQPage JSON-LD present — rich results ended May 2026 (checks 358/414); keep only visible Q&A');
    else if (faqPairs.length >= 2) pass(110);
    else fail(110, `Only ${faqPairs.length} visible h3 Q&A pairs (need >=2 for users and LLM extraction)`);
    if ($article.find('details').length) warn(359, '<details> accordion found — answers must be expanded in raw HTML');
    if (faqPairs.length >= 2 && !faqPage) pass(359);
    else if (!faqPage) fail(359, 'FAQ must be visible heading-based Q&A: real <h3> questions + <p> answers');
  }

  // ---- per-H2 chunk hygiene (340 / 341 / 342 / 343 / 357) ------------------
  {
    const pronounHits = [];
    const entityMisses = [];
    const hedgeHits = [];
    const slowAnswers = [];
    const wordBandWarn = [];
    const wordBandFail = [];

    const headings = $article.find('h2, h3').toArray();
    for (const el of headings) {
      const $h = $(el);
      const label = $h.text().trim().slice(0, 50);
      const $answerBlock = $h.nextUntil('h1,h2,h3');
      const $firstP = $answerBlock.filter('p').add($answerBlock.find('p')).first();
      if ($firstP.length) {
        const pText = $firstP.text().trim();
        if (PRONOUN_OPENER_RE.test(pText) || AS_MENTIONED_RE.test(pText)) pronounHits.push(label);
        const first = splitSentences(pText)[0] || '';
        const fw = countWords(first);
        if (HEDGE_RE.test(first)) hedgeHits.push(label);
        if (fw > MAX_SENTENCE_WORDS) slowAnswers.push({ label, fw, hard: true });
        else if (fw > 25) slowAnswers.push({ label, fw, hard: false });
      }
      if (el.name !== 'h2') continue;
      const $block = $h.nextUntil('h1,h2');
      const words = countWords($block.text());
      if (words < 40 || words > 800) wordBandFail.push(`"${label}" ${words}w`);
      else if (words < 200 || words > 400) wordBandWarn.push(`"${label}" ${words}w`);
      if (biz.name) {
        const blockText = `${$h.text()} ${$block.text()}`.toLowerCase();
        if (!blockText.includes(entity.toLowerCase())) entityMisses.push(label);
      }
    }

    if (pronounHits.length) fail(340, `Section-opening pronoun/back-reference under: ${pronounHits.slice(0, 3).join(' | ')}`);
    else pass(340);

    if (!biz.name) warn(341, 'No business name in brief — entity naming not verifiable');
    else if (entityMisses.length) fail(341, `Entity "${entity}" not named in H2 blocks: ${entityMisses.slice(0, 3).join(' | ')}`);
    else pass(341);

    if (wordBandFail.length) fail(342, `H2 sections outside 40-800 words (merge/split): ${wordBandFail.slice(0, 3).join(', ')}`);
    else if (wordBandWarn.length) warn(342, `H2 sections outside the 200-400 word band: ${wordBandWarn.slice(0, 4).join(', ')}`);
    else pass(342);

    const hardSlow = slowAnswers.filter((s) => s.hard);
    if (hardSlow.length) fail(343, `First sentence over ${MAX_SENTENCE_WORDS} words under: ${hardSlow.slice(0, 3).map((s) => s.label).join(' | ')}`);
    else if (slowAnswers.length) warn(343, `First sentence over 25 words under: ${slowAnswers.slice(0, 3).map((s) => s.label).join(' | ')}`);
    else pass(343);

    if (hedgeHits.length) fail(357, `Hedged/deferred first sentence under: ${hedgeHits.slice(0, 3).join(' | ')}`);
    else pass(357);

    // 339 / 707 roll-ups
    const f = failedIds();
    if (!f.has(340) && !f.has(341)) pass(339);
    else fail(339, 'Sections not independently comprehensible (see 340/341)');
    if (!f.has(343) && !f.has(357)) pass(707);
    else fail(707, 'Answer-first structure broken (see 343/357)');
  }

  // ---- sentence statistics (344 / 704) -------------------------------------
  {
    const sentences = [];
    let longParas = 0;
    for (const el of $article.find('p, li').toArray()) {
      const ss = splitSentences($(el).text()).filter((s) => countWords(s) >= 3);
      sentences.push(...ss);
      if (el.name === 'p' && ss.length > 4) longParas++;
    }
    const avg = sentences.length
      ? sentences.reduce((a, s) => a + countWords(s), 0) / sentences.length
      : 0;
    const over = sentences.filter((s) => countWords(s) > MAX_SENTENCE_WORDS).length;
    if (avg > 28) fail(344, `Average sentence length ${avg.toFixed(1)} words (need <=22)`);
    else if (avg > 22 || over || longParas) {
      warn(344, `avg ${avg.toFixed(1)}w${over ? `, ${over} sentence(s) over ${MAX_SENTENCE_WORDS}w` : ''}${longParas ? `, ${longParas} paragraph(s) over 4 sentences` : ''}`);
    } else pass(344);
    if (avg < 25) pass(704);
    else fail(704, `Average sentence length ${avg.toFixed(1)} words (Flesch proxy needs <25)`);
  }

  // ---- list item substance (347) -------------------------------------------
  {
    const short = [];
    for (const el of $article.find('ul li, ol li').toArray()) {
      const $li = $(el);
      if ($li.closest('nav').length) continue;
      const w = countWords($li.text());
      if (w > 0 && w < MIN_LI_WORDS) short.push(`"${$li.text().trim().slice(0, 30)}" (${w}w)`);
    }
    if (short.length) fail(347, `List items under ${MIN_LI_WORDS} words: ${short.slice(0, 3).join(', ')}`);
    else pass(347);
  }

  // ---- key facts block on long pages (348) ---------------------------------
  {
    const totalWords = countWords($article.text());
    if (totalWords <= 1200) pass(348);
    else {
      const $kf = $article.find('ul.key-facts, ul[data-key-facts]').first();
      if (!$kf.length) fail(348, `Page is ${totalWords} words but has no 40-60 word key-facts <ul> near the top`);
      else {
        const w = countWords($kf.text());
        if (w >= 40 && w <= 60) pass(348);
        else warn(348, `Key-facts block is ${w} words (target 40-60)`);
      }
    }
  }

  // ---- definition block (360) ----------------------------------------------
  {
    let found = false;
    for (const el of $article.find('p').toArray()) {
      const $p = $(el);
      if (!$p.find('strong, b').length) continue;
      const t = $p.text();
      if (/\bis an? \b/i.test(t) && countWords(t) <= 35) { found = true; break; }
    }
    if (found) pass(360);
    else warn(360, 'No <=35-word definition block with the term in <strong> as grammatical subject');
  }

  // ---- numbered steps (364) ------------------------------------------------
  {
    const ok = $article.find('ol').toArray().some((el) => $(el).find('li').length >= 3);
    if (ok) pass(364);
    else warn(364, 'No visible numbered step list (<ol> with >=3 items) for process content');
  }

  // ---- question-form headings (706) ----------------------------------------
  {
    const QWORD_RE = /^(how|what|why|which|when|where|who|can|do|does|is|are|should)\b/i;
    const h2s = $article.find('h2').toArray().map((el) => $(el).text().trim()).filter(Boolean);
    const nonQ = h2s.filter((t) => !/\?\s*$/.test(t) && !QWORD_RE.test(t));
    if (!h2s.length) fail(706, 'No H2 headings at all');
    else if (nonQ.length / h2s.length > 0.3) fail(706, `Label-style headings (phrase as queries): ${nonQ.slice(0, 3).join(' | ')}`);
    else if (nonQ.length) warn(706, `Non-question headings: ${nonQ.slice(0, 3).join(' | ')}`);
    else pass(706);
  }

  // ---- tables anchored and verdicted (346 / 362) ---------------------------
  {
    const tables = $article.find('table').toArray();
    if (!tables.length) { pass(346); pass(362); }
    else {
      let unanchored = 0;
      let unverdicted = 0;
      for (const t of tables) {
        const $prev = $(t).prev();
        if (!($prev.is('p') && countWords($prev.text()) >= 6)) unanchored++;
        const $next = $(t).next();
        if (!($next.is('p') && countWords($next.text()) >= 6)) unverdicted++;
      }
      if (unanchored) warn(346, `${unanchored} table(s) without a preceding sentence naming what is compared`);
      else pass(346);
      if (unverdicted) warn(362, `${unverdicted} table(s) without a one-sentence verdict line after`);
      else pass(362);
    }
  }

  // ---- breadcrumb HTML + schema (91) ---------------------------------------
  // ---- LocalBusiness JSON-LD (132 / 221 / 222 / 223 / 224 / 225) -----------
  {
    const scripts = $('script[type="application/ld+json"]').toArray();
    let parseError = null;
    const nodes = [];
    for (const el of scripts) {
      try {
        const parsed = JSON.parse($(el).text() || 'null');
        if (!parsed) continue;
        const list = parsed['@graph'] ? parsed['@graph'] : [parsed];
        for (const n of [].concat(list)) if (n && typeof n === 'object') nodes.push(n);
      } catch (err) {
        parseError = err.message;
      }
    }
    if (parseError) fail(223, `JSON-LD does not parse: ${parseError}`);

    const typeOf = (n) => [].concat(n['@type'] || []).map(String);
    const bizNode = nodes.find((n) => typeOf(n).some((t) => KNOWN_SUBTYPES.has(t)))
      || nodes.find((n) => typeOf(n).some((t) => /Business$/.test(t)));
    const crumbNode = nodes.find((n) => typeOf(n).includes('BreadcrumbList'));

    const visibleCrumb = $('nav').toArray().some((el) => /breadcrumb/i.test($(el).attr('aria-label') || ''))
      || $('.breadcrumb').length > 0;
    if (visibleCrumb && crumbNode) pass(91);
    else fail(91, `Breadcrumb: visible nav ${visibleCrumb ? 'present' : 'MISSING'}, BreadcrumbList schema ${crumbNode ? 'present' : 'MISSING'}`);

    if (!bizNode) {
      fail(132, 'No LocalBusiness (or subtype) JSON-LD node on the page');
    } else {
      pass(132);
      const types = typeOf(bizNode);
      const expected = guessSubtype(biz.category);
      if (types.includes('LocalBusiness') && types.length === 1) {
        if (expected !== 'LocalBusiness') fail(221, `Generic LocalBusiness type — category "${biz.category}" maps to ${expected}`);
        else warn(221, 'Generic LocalBusiness type — no specific subtype matched the category; pick one manually');
      } else pass(221);

      if (String(bizNode['@id'] || '').endsWith('#organization')) pass(222);
      else warn(222, '@id should be a stable https://origin/#organization referenced by other nodes');

      const addr = bizNode.address && typeof bizNode.address === 'object' ? bizNode.address : {};
      const missing = [];
      if (!bizNode.name) missing.push('name');
      if (!bizNode.url) missing.push('url');
      if (!bizNode.image) missing.push('image');
      if (biz.phone && !bizNode.telephone) missing.push('telephone');
      if (biz.address && !addr.streetAddress) missing.push('address.streetAddress');
      if (biz.city && !addr.addressLocality) missing.push('address.addressLocality');
      if (biz.country && !addr.addressCountry) missing.push('address.addressCountry');
      if (!parseError) {
        if (missing.length) fail(223, `LocalBusiness missing required fields: ${missing.join(', ')}`);
        else pass(223);
      }
      if (bizNode.telephone && biz.phone && bizNode.telephone !== toE164(biz.phone)) {
        warn(223, `telephone "${bizNode.telephone}" should be E.164 (${toE164(biz.phone)}) and byte-match GBP`);
      }
      if (!addr.postalCode) warn(223, 'PostalAddress.postalCode missing — add it to match GBP exactly');

      const geo = bizNode.geo;
      if (!geo || !geo.latitude || !geo.longitude) fail(224, 'geo GeoCoordinates missing from LocalBusiness');
      else if (String(geo.latitude).includes(GEO_PLACEHOLDER) || String(geo.longitude).includes(GEO_PLACEHOLDER)) {
        warn(224, 'geo is the placeholder — paste 6-decimal coordinates from your actual map pin before publishing');
      } else pass(224);

      if (bizNode.openingHoursSpecification) pass(225);
      else if (mapHours(b.hours)) fail(225, 'Brief has hours but openingHoursSpecification is missing from the schema');
      else warn(225, 'openingHoursSpecification omitted (no hours in brief) — add hours matching GBP');
    }
  }

  return finalize();

  function finalize() {
    const failedIdsSet = new Set(failed.map((f) => f.checkId));
    const passed = [...passedSet].filter((id) => !failedIdsSet.has(id)).sort((a, c) => a - c);
    return { passed, failed, warnings };
  }
}
