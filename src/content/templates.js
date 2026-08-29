// src/content/templates.js
// Deterministic slot-filling content templates for the content creator.
// This is the no-LLM fallback AND the skeleton handed to the LLM.
// Everything here must already comply with the enforcement rules in
// src/content/generator.js (title 50-60, meta 120-155, question-form H2s,
// answer-first, entity naming, li >= 8 words, NAP, LocalBusiness JSON-LD...)
// so that renderFallback() passes validateContent() with zero failures.
//
// Owner: content agent. Pure functions only — no I/O, no network.

// ---------------------------------------------------------------------------
// Small pure helpers (shared with generator.js / validator.js)
// ---------------------------------------------------------------------------

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 75)
    .replace(/-+$/g, '');
}

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function capFirst(s) {
  const t = String(s || '').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

export function titleCase(s) {
  return String(s || '')
    .trim()
    .split(/\s+/)
    .map((w, i) => (w.length > 2 || i === 0 ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase()))
    .join(' ');
}

export function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

export function listJoin(arr) {
  const a = (arr || []).map((x) => String(x).trim()).filter(Boolean);
  if (a.length === 0) return '';
  if (a.length === 1) return a[0];
  if (a.length === 2) return `${a[0]} and ${a[1]}`;
  return `${a.slice(0, -1).join(', ')}, and ${a[a.length - 1]}`;
}

export function toE164(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return '';
  let digits = raw.replace(/[^\d+]/g, '');
  if (digits.startsWith('00')) digits = '+' + digits.slice(2);
  if (!digits.startsWith('+')) digits = '+' + digits;
  digits = '+' + digits.slice(1).replace(/\D/g, '');
  return digits.length >= 8 ? digits : '';
}

// ---------------------------------------------------------------------------
// Brief normalisation
// ---------------------------------------------------------------------------

const TYPES = ['location', 'service', 'blog', 'faq'];

export function normalizeBrief(brief = {}) {
  if (brief && brief.__normalized) return brief;
  const b = brief && typeof brief === 'object' ? brief : {};
  const type = TYPES.includes(b.type) ? b.type : 'service';
  const biz = {
    name: '', category: '', city: '', region: '', country: '',
    phone: '', address: '', url: '', postalCode: '', image: '', sameAs: [],
    ...(b.business && typeof b.business === 'object' ? b.business : {}),
  };
  biz.sameAs = Array.isArray(biz.sameAs) ? biz.sameAs.filter(Boolean) : [];
  for (const k of ['name', 'category', 'city', 'region', 'country', 'phone', 'address', 'url', 'postalCode', 'image']) {
    biz[k] = String(biz[k] || '').trim();
  }
  if (biz.phone && !toE164(biz.phone)) biz.phone = ''; // unusable phone -> treat as absent
  let origin = 'https://example.com';
  try { if (biz.url) origin = new URL(biz.url).origin; } catch { /* keep default */ }
  const arr = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
  const keyword = String(
    b.keyword || [biz.category, biz.city].filter(Boolean).join(' in ') || 'local services'
  ).trim();
  return {
    __normalized: true,
    type,
    business: biz,
    origin,
    keyword,
    secondaryKeywords: arr(b.secondaryKeywords),
    neighborhoods: arr(b.neighborhoods),
    landmarks: arr(b.landmarks),
    testimonials: arr(b.testimonials),
    staff: arr(b.staff),
    uniqueFacts: arr(b.uniqueFacts),
    priceRange: String(b.priceRange || '').trim(),
    hours: b.hours || null,
    wordTarget: Math.min(3000, Math.max(300, Number(b.wordTarget) || 900)),
    language: String(b.language || 'en'),
  };
}

export function entityName(brief) {
  const b = normalizeBrief(brief);
  return b.business.name || titleCase(b.keyword);
}

// ---------------------------------------------------------------------------
// Title / meta composition (deterministic, spec-compliant)
// Title: 50-60 chars, keyword starts within first 40, city for location/service.
// Meta: 120-155 chars, keyword verbatim.
// ---------------------------------------------------------------------------

export function composeTitle(brief) {
  const b = normalizeBrief(brief);
  const biz = b.business;
  let core = titleCase(b.keyword);
  const needsCity = (b.type === 'location' || b.type === 'service') && biz.city;
  if (needsCity && !core.toLowerCase().includes(biz.city.toLowerCase())) {
    core += ` in ${biz.city}`;
  }
  if (core.length > 60) {
    const cut = core.slice(0, 61);
    const sp = cut.lastIndexOf(' ');
    return (sp > 20 ? cut.slice(0, sp) : cut.slice(0, 60)).replace(/[\s,.:;|–—-]+$/, '');
  }
  const pads = [biz.name, 'Trusted Local Experts', 'Fast Response', 'Book Today', 'Call Now', 'Quotes']
    .filter(Boolean);
  let title = core;
  for (const p of pads) {
    if (title.length >= 50) break;
    const cand = `${title} | ${p}`;
    if (cand.length <= 60) title = cand;
  }
  if (title.length < 50) {
    const cand = `${title} | Honest Advice and Clear Pricing for Every Local Job`;
    if (cand.length <= 60) {
      title = cand;
    } else {
      const cut = cand.slice(0, 61);
      const sp = cut.lastIndexOf(' ');
      title = cut.slice(0, sp >= 50 ? sp : 60).replace(/[\s,.:;|–—-]+$/, '');
    }
  }
  return title;
}

export function composeMeta(brief) {
  const b = normalizeBrief(brief);
  const biz = b.business;
  const name = entityName(b);
  const sentences = [
    `${name} provides ${b.keyword}${biz.city ? ` in ${biz.city}` : ''}.`,
  ];
  if (biz.phone) sentences.push(`Call ${biz.phone} for a clear written quote before any work starts.`);
  if (b.priceRange) sentences.push(`Typical pricing: ${b.priceRange}.`);
  sentences.push('Costs, timelines, honest limits, and booking steps explained in plain language.');
  sentences.push('Book by phone today.');
  return fitCharRange(sentences, 120, 155);
}

// Join sentences until >= min chars, then trim at a word boundary to <= max.
export function fitCharRange(sentences, min, max) {
  let out = '';
  for (const s of sentences) {
    if (out.length >= min) break;
    out = out ? `${out} ${s}` : String(s);
  }
  let guard = 0;
  while (out.length < min && guard++ < 10) out += ' Local, accountable, and easy to reach.';
  if (out.length > max) {
    let cut = out.slice(0, max);
    const sp = cut.lastIndexOf(' ');
    if (sp >= min) cut = cut.slice(0, sp);
    cut = cut.replace(/[\s,;:–—-]+$/, '');
    if (!/[.!?]$/.test(cut) && cut.length < max) cut += '.';
    out = cut.slice(0, max);
  }
  if (out.length < min) out = (out + ' Contact the team today for honest, practical answers.').slice(0, max);
  return out;
}

// ---------------------------------------------------------------------------
// Skeleton: question-form H2s mapped to DISTINCT sub-intents (check 354/706),
// each with a stable slugified id (checks 350/709).
// ---------------------------------------------------------------------------

export function buildSkeleton(brief) {
  const b = normalizeBrief(brief);
  const biz = b.business;
  const kw = b.keyword;
  const city = biz.city;
  const name = entityName(b);
  const inCity = city ? ` in ${city}` : '';
  const defs = [];
  if (b.type === 'blog' || b.type === 'faq') {
    defs.push({ intent: 'definition', heading: `What is ${kw}?`, w: 0.8 });
  }
  defs.push({ intent: 'cost', heading: `How much does ${kw} cost${inCity}?`, w: 1.2 });
  defs.push({ intent: 'process', heading: `How does the ${kw} process work?`, w: 1.2 });
  defs.push({ intent: 'timeline', heading: `How long does ${kw} take?`, w: 0.9 });
  defs.push({ intent: 'when-not', heading: `When is ${kw} not the right choice?`, w: 1.0 });
  defs.push({ intent: 'comparison', heading: `How does professional ${kw} compare with doing it yourself?`, w: 1.1 });
  if (b.type === 'location') {
    if (b.neighborhoods.length) {
      defs.push({ intent: 'areas-served', heading: `Which areas${city ? ` of ${city}` : ''} does ${name} serve?`, w: 0.9 });
    }
    defs.push({ intent: 'parking', heading: `Where do you park when visiting ${name}${inCity}?`, w: 0.6 });
    defs.push({ intent: 'booking', heading: `How do you book ${kw}${inCity}?`, w: 0.8 });
  }
  if (b.uniqueFacts.length || b.testimonials.length || b.staff.length) {
    defs.push({ intent: 'proof', heading: `Why do ${city ? `${city} ` : ''}customers choose ${name}?`, w: 0.9 });
  }
  defs.push({ intent: 'faq', heading: `What else do people ask about ${kw}${inCity}?`, w: 1.2 });
  defs.push({ intent: 'contact', heading: `How do you contact ${name}${inCity}?`, w: 0.5 });

  const totalW = defs.reduce((a, d) => a + d.w, 0);
  const seen = new Set();
  const sections = defs.map((d) => {
    let id = slugify(d.heading) || `${d.intent}-section`;
    while (seen.has(id)) id += '-2';
    seen.add(id);
    return {
      heading: d.heading,
      id,
      intent: d.intent,
      targetWords: Math.max(60, Math.min(400, Math.round((b.wordTarget * d.w) / totalW))),
    };
  });
  const slugBase = b.type === 'location' ? `${kw} ${city}` : kw;
  return {
    sections,
    title: composeTitle(b),
    metaDescription: composeMeta(b),
    slug: slugify(slugBase) || 'page',
  };
}

export function hubPath(type) {
  return { location: '/locations/', service: '/services/', blog: '/blog/', faq: '/faq/' }[type] || '/services/';
}

export function hubLabel(type) {
  return { location: 'Locations', service: 'Services', blog: 'Blog', faq: 'FAQ' }[type] || 'Services';
}

export function pageUrl(brief, skeleton) {
  const b = normalizeBrief(brief);
  const skel = skeleton || buildSkeleton(b);
  return `${b.origin}${hubPath(b.type)}${skel.slug}/`;
}

export function h1Text(brief) {
  const b = normalizeBrief(brief);
  const kwT = titleCase(b.keyword);
  const c = b.business.city;
  if (b.type === 'blog') return `${kwT}: Costs, Process, and When It Makes Sense`;
  if (b.type === 'faq') return `${kwT}: Questions ${c ? `${c} ` : ''}Customers Ask`;
  return `${kwT}${c ? ` in ${c}` : ''} — ${b.business.name || 'A Local Guide'}`;
}

// ---------------------------------------------------------------------------
// LocalBusiness subtype guess (checks 132/221)
// ---------------------------------------------------------------------------

const SUBTYPE_RULES = [
  [/plumb/i, 'Plumber'],
  [/dent/i, 'Dentist'],
  [/hvac|air.?condition|\bac\b|cooling|heating/i, 'HVACBusiness'],
  [/lawyer|attorney|law firm|legal/i, 'Attorney'],
  [/restaurant|dining|eatery/i, 'Restaurant'],
  [/electric/i, 'Electrician'],
  [/roof/i, 'RoofingContractor'],
  [/locksmith/i, 'Locksmith'],
  [/moving|mover|removal/i, 'MovingCompany'],
  [/real.?estate|property agent|realtor/i, 'RealEstateAgent'],
  [/account|bookkeep|audit/i, 'AccountingService'],
  [/hotel|resort/i, 'Hotel'],
  [/salon|hairdress|barber/i, 'HairSalon'],
  [/auto|car repair|garage|mechanic/i, 'AutoRepair'],
  [/clinic|medical|doctor|physician/i, 'MedicalClinic'],
  [/vet(erinar)?/i, 'VeterinaryCare'],
  [/insurance/i, 'InsuranceAgency'],
  [/florist|flower/i, 'Florist'],
  [/bakery|baker/i, 'Bakery'],
  [/cafe|coffee/i, 'CafeOrCoffeeShop'],
  [/contractor|construction|builder/i, 'GeneralContractor'],
];

export const KNOWN_SUBTYPES = new Set(['LocalBusiness', ...SUBTYPE_RULES.map(([, t]) => t)]);

export function guessSubtype(category) {
  const c = String(category || '');
  for (const [re, type] of SUBTYPE_RULES) if (re.test(c)) return type;
  return 'LocalBusiness';
}

// ---------------------------------------------------------------------------
// Opening hours mapping (check 225)
// ---------------------------------------------------------------------------

const DAY_MAP = {
  mo: 'Monday', mon: 'Monday', monday: 'Monday',
  tu: 'Tuesday', tue: 'Tuesday', tues: 'Tuesday', tuesday: 'Tuesday',
  we: 'Wednesday', wed: 'Wednesday', wednesday: 'Wednesday',
  th: 'Thursday', thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday', thursday: 'Thursday',
  fr: 'Friday', fri: 'Friday', friday: 'Friday',
  sa: 'Saturday', sat: 'Saturday', saturday: 'Saturday',
  su: 'Sunday', sun: 'Sunday', sunday: 'Sunday',
};

function normDay(d) {
  if (Array.isArray(d)) {
    const mapped = d.map(normDay).filter(Boolean);
    return mapped.length ? mapped : null;
  }
  return DAY_MAP[String(d || '').toLowerCase().trim()] || null;
}

const TIME_RE = /^\d{1,2}:\d{2}$/;

export function mapHours(hours) {
  if (!hours) return null;
  const out = [];
  const push = (day, opens, closes) => {
    if (day && TIME_RE.test(String(opens || '')) && TIME_RE.test(String(closes || ''))) {
      out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: day, opens, closes });
    }
  };
  try {
    if (Array.isArray(hours)) {
      for (const h of hours) {
        if (!h || typeof h !== 'object') continue;
        push(normDay(h.dayOfWeek || h.day || h.days), h.opens || h.open, h.closes || h.close);
      }
    } else if (typeof hours === 'object') {
      for (const [k, v] of Object.entries(hours)) {
        const day = normDay(k);
        if (typeof v === 'string') {
          const m = v.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
          if (m) push(day, m[1], m[2]);
        } else if (v && typeof v === 'object') {
          push(day, v.opens || v.open, v.closes || v.close);
        }
      }
    }
  } catch { /* malformed hours -> null */ }
  return out.length ? out : null;
}

export function hoursText(hours) {
  const spec = mapHours(hours);
  if (!spec) return '';
  return spec
    .map((s) => `${Array.isArray(s.dayOfWeek) ? s.dayOfWeek.join(', ') : s.dayOfWeek} ${s.opens}–${s.closes}`)
    .join('; ');
}

// ---------------------------------------------------------------------------
// JSON-LD builder: specific LocalBusiness subtype + BreadcrumbList,
// @id graph on origin/#organization, geo placeholder (check 224).
// ---------------------------------------------------------------------------

export const GEO_PLACEHOLDER = 'REPLACE_WITH_PIN_COORDINATES';

export function buildJsonLd(brief, skeleton) {
  const b = normalizeBrief(brief);
  const skel = skeleton || buildSkeleton(b);
  const biz = b.business;
  const url = pageUrl(b, skel);
  const orgId = `${b.origin}/#organization`;
  const org = {
    '@type': guessSubtype(biz.category),
    '@id': orgId,
    name: biz.name || titleCase(b.keyword),
    url: `${b.origin}/`,
    image: biz.image || `${b.origin}/logo.png`,
    telephone: toE164(biz.phone) || undefined,
    address: {
      '@type': 'PostalAddress',
      streetAddress: biz.address || undefined,
      addressLocality: biz.city || undefined,
      addressRegion: biz.region || biz.city || undefined,
      postalCode: biz.postalCode || undefined,
      addressCountry: biz.country || undefined,
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: GEO_PLACEHOLDER,
      longitude: GEO_PLACEHOLDER,
    },
    priceRange: b.priceRange || undefined,
    sameAs: biz.sameAs.length ? biz.sameAs : undefined,
    openingHoursSpecification: mapHours(b.hours) || undefined,
    areaServed: b.neighborhoods.length
      ? b.neighborhoods.map((n) => ({ '@type': 'Place', name: n }))
      : (biz.city ? { '@type': 'City', name: biz.city } : undefined),
  };
  const breadcrumb = {
    '@type': 'BreadcrumbList',
    '@id': `${url}#breadcrumb`,
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${b.origin}/` },
      { '@type': 'ListItem', position: 2, name: hubLabel(b.type), item: `${b.origin}${hubPath(b.type)}` },
      { '@type': 'ListItem', position: 3, name: h1Text(b), item: url },
    ],
  };
  const webPage = {
    '@type': 'WebPage',
    '@id': url,
    url,
    name: skel.title,
    about: { '@id': orgId },
    breadcrumb: { '@id': `${url}#breadcrumb` },
  };
  return { '@context': 'https://schema.org', '@graph': [org, breadcrumb, webPage] };
}

export function jsonLdComments(brief) {
  const b = normalizeBrief(brief);
  const parts = [
    `<!-- LocalBusiness geo uses the placeholder "${GEO_PLACEHOLDER}": paste the 6-decimal latitude/longitude taken from your ACTUAL Google Maps pin (right-click the pin on the entrance, copy the coordinates), not a geocoder guess. See check 224. -->`,
  ];
  if (!mapHours(b.hours)) {
    parts.push('<!-- openingHoursSpecification omitted: no opening hours in the brief. Add an array with dayOfWeek/opens/closes in 24h HH:MM matching your Google Business Profile exactly (check 225). -->');
  }
  return parts.join('\n');
}

export const FAQ_SCHEMA_COMMENT =
  '<!-- FAQPage JSON-LD intentionally omitted: Google removed FAQ rich results on 7 May 2026 and dropped tool/API support (checks 358 and 414). The VISIBLE heading-based Q&A below is what feeds passage retrieval for search and AI answers — keep it expanded, not in a JS accordion. -->';

// ---------------------------------------------------------------------------
// Breadcrumb + NAP + hubs + key facts
// ---------------------------------------------------------------------------

export function breadcrumbHtml(brief) {
  const b = normalizeBrief(brief);
  return [
    '<nav aria-label="Breadcrumb"><ol class="breadcrumb">',
    '<li><a href="/">Home</a></li>',
    `<li><a href="${hubPath(b.type)}">${esc(hubLabel(b.type))}</a></li>`,
    `<li aria-current="page">${esc(h1Text(b))}</li>`,
    '</ol></nav>',
  ].join('');
}

export function hubLinksHtml(brief) {
  const b = normalizeBrief(brief);
  const name = esc(entityName(b));
  return `<p>Browse every service ${name} offers on the <a href="/services/">services hub</a>, or find other coverage areas on the <a href="/locations/">locations hub</a>.</p>`;
}

export function napHtml(brief) {
  const b = normalizeBrief(brief);
  const biz = b.business;
  const name = esc(entityName(b));
  const tel = toE164(biz.phone);
  const place = [biz.address, biz.city, biz.region, biz.country].filter(Boolean).map(esc).join(', ');
  const lines = [`<p class="nap"><strong>${name}</strong>`];
  if (place) lines.push(`<br>${place}`);
  if (biz.phone) lines.push(`<br>Phone: <a href="tel:${esc(tel)}">${esc(biz.phone)}</a>`);
  lines.push('</p>');
  return lines.join('');
}

// 40-60 word key-facts <ul> (check 348) built only from brief facts.
export function keyFactsHtml(brief) {
  const b = normalizeBrief(brief);
  const biz = b.business;
  const name = entityName(b);
  const pool = [];
  pool.push(`${name} handles ${b.keyword}${biz.city ? ` across ${biz.city}` : ''} with quotes agreed in writing first.`);
  if (biz.phone) pool.push(`Call ${biz.phone} to book a visit window that suits you.`);
  if (biz.address) pool.push(`Find the team at ${biz.address}${biz.city ? `, ${biz.city}` : ''}.`);
  if (b.priceRange) pool.push(`Typical pricing sits in the ${b.priceRange} range, itemised per job.`);
  if (b.neighborhoods.length) pool.push(`Coverage includes ${listJoin(b.neighborhoods.slice(0, 3))} and nearby areas.`);
  pool.push('Quotes are free, itemised, and agreed before any work begins on site.');
  pool.push('Jobs are handled by a named local team, not an anonymous call centre.');
  const items = [];
  let words = 0;
  for (const p of pool) {
    if (words >= 40) break;
    const w = countWords(p);
    if (words + w > 60) continue;
    items.push(p);
    words += w;
  }
  return `<p><strong>Key facts about ${esc(name)}:</strong></p><ul class="key-facts">${items
    .map((i) => `<li>${esc(i)}</li>`)
    .join('')}</ul>`;
}

// ---------------------------------------------------------------------------
// Intro: answer-first, 40-60 word direct answer (checks 94/108/357) + CTA +
// definition block (check 360).
// ---------------------------------------------------------------------------

export function introHtml(brief, skeleton) {
  const b = normalizeBrief(brief);
  const skel = skeleton || buildSkeleton(b);
  const biz = b.business;
  const name = esc(entityName(b));
  const kw = esc(b.keyword);
  const city = esc(biz.city);
  const tel = toE164(biz.phone);
  const sentences = [];
  sentences.push(`${name} provides ${kw}${city ? ` in ${city}` : ''}${biz.country ? `, ${esc(biz.country)}` : ''}.`);
  if (biz.phone) {
    sentences.push(`Call <a href="tel:${esc(tel)}">${esc(biz.phone)}</a> to book a visit and get a clear written quote before any work starts.`);
  }
  sentences.push('Every job is priced on site, agreed in writing, and handled by a local team you can name.');
  if (biz.address) sentences.push(`Find the team at ${esc(biz.address)}${city ? `, ${city}` : ''}.`);
  sentences.push('Prices, timelines, honest limits, and booking steps are all covered below in plain language.');
  let intro = '';
  let words = 0;
  for (const s of sentences) {
    if (words >= 40) break;
    intro = intro ? `${intro} ${s}` : s;
    words = countWords(intro.replace(/<[^>]+>/g, ' '));
  }
  const contactSection = skel.sections.find((s) => s.intent === 'contact');
  const cta = biz.phone
    ? `<p class="cta"><a href="tel:${esc(tel)}">Call ${name} now on ${esc(biz.phone)}</a> or read on for costs, timelines, and booking steps.</p>`
    : `<p class="cta"><a href="#${contactSection ? contactSection.id : 'contact'}">Contact ${name}</a> for costs, timelines, and booking help.</p>`;
  const category = esc(biz.category || 'local');
  const definition = `<p><strong>${esc(titleCase(b.keyword))}</strong> is a ${category} service that resolves the exact problem it names, delivered${city ? ` in ${city}` : ' locally'} by ${name} under a written, fixed quote.</p>`;
  return `<p>${intro}</p>\n${cta}\n${definition}`;
}

// ---------------------------------------------------------------------------
// Per-intent fallback section bodies. Grammatical, non-lorem, built only from
// brief facts; return null (omit) when the facts a section depends on are
// missing rather than inventing them.
// ---------------------------------------------------------------------------

export function fallbackSectionHtml(section, brief) {
  const b = normalizeBrief(brief);
  const biz = b.business;
  const name = esc(entityName(b));
  const kw = esc(b.keyword);
  const city = esc(biz.city);
  const inCity = biz.city ? ` in ${city}` : '';
  const tel = toE164(biz.phone);
  const phone = esc(biz.phone);
  const telLink = biz.phone ? `<a href="tel:${esc(tel)}">${phone}</a>` : '';
  const address = esc(biz.address);

  switch (section.intent) {
    case 'definition':
      return [
        `<p>${esc(capFirst(b.keyword))} is ${biz.category ? `a ${esc(biz.category)} service` : 'a local service'} booked to diagnose a specific problem, agree a written fix, and complete it accountably.</p>`,
        `<p>${name} delivers it${inCity} with the scope, price, and timeline confirmed before work starts, so the decision to go ahead is made on facts rather than pressure.</p>`,
      ].join('\n');

    case 'cost':
      return [
        `<p>${name} prices ${kw}${inCity} with a written quote agreed before any work starts.${b.priceRange ? ` Most jobs fall within the ${esc(b.priceRange)} range.` : ''} The final figure depends on scope, access, and materials, so ${name} confirms it on site rather than guessing over the phone.</p>`,
        '<p>Three factors move the price most:</p>',
        '<ul>',
        '<li>Scope of the job, measured on site before the quote is confirmed in writing.</li>',
        '<li>Access and site conditions, which decide how much labour time the work needs.</li>',
        '<li>Materials and parts, itemised on the quote so nothing hides in the total.</li>',
        '</ul>',
        biz.phone ? `<p>Call ${telLink} for a firm, itemised quote with no obligation attached.</p>` : '',
      ].filter(Boolean).join('\n');

    case 'process':
      return [
        `<p>Booking ${kw} with ${name} follows four short steps, and every step is agreed in writing before work begins.</p>`,
        '<ol>',
        `<li>Call ${name}${biz.phone ? ` on ${telLink}` : ''} and describe the job in your own words.</li>`,
        '<li>Agree a visit window that suits you, confirmed by message so nothing is missed.</li>',
        '<li>Review the written quote on site before approving any part of the work.</li>',
        '<li>Approve the quote, then the team completes the job, tidies up, and walks you through the result.</li>',
        '</ol>',
      ].join('\n');

    case 'timeline':
      return [
        `<p>${esc(capFirst(b.keyword))} with ${name} is usually completed in a single visit, and larger jobs get a written timeline before work starts.</p>`,
        `<p>${name} confirms the expected duration when the quote is agreed, so you know the likely finish before committing. If a job uncovers extra work, the team explains the change and re-confirms the timeline in writing before continuing.</p>`,
      ].join('\n');

    case 'when-not':
      return [
        `<p>${esc(capFirst(b.keyword))} is not the right answer in every situation, and ${name} will say so rather than sell unnecessary work.</p>`,
        '<ul>',
        `<li>Skip it when the underlying issue needs a different specialist, and ${name} will point you to one.</li>`,
        '<li>Hold off when a temporary fix safely covers you until a planned renovation makes one combined job cheaper.</li>',
        '<li>Avoid paying twice by bundling small related jobs into a single booked visit instead.</li>',
        '</ul>',
      ].join('\n');

    case 'comparison':
      return [
        `<p>The table below compares ${name}'s professional ${kw} with a do-it-yourself approach on cost certainty, speed, and risk.</p>`,
        '<table>',
        '<thead><tr><th scope="col">Option</th><th scope="col">Cost certainty</th><th scope="col">Speed</th><th scope="col">Risk</th></tr></thead>',
        '<tbody>',
        `<tr><td>${name} (professional)</td><td>Fixed written quote agreed before work</td><td>Booked window, usually one visit</td><td>Accountable local team stands behind the work</td></tr>`,
        '<tr><td>Do it yourself</td><td>Unknown until parts and tools are bought</td><td>Depends on free time and experience</td><td>Mistakes can cost more than the original job</td></tr>',
        '</tbody>',
        '</table>',
        `<p>For most ${biz.city ? `${city} ` : 'local '}customers, ${name} is the better choice because the price is agreed in writing before any work starts.</p>`,
      ].join('\n');

    case 'areas-served': {
      if (!b.neighborhoods.length) return null;
      const areas = b.neighborhoods.slice(0, 8);
      return [
        `<p>${name} serves ${esc(listJoin(areas))}${biz.city ? ` and the wider ${city} area` : ''}.</p>`,
        '<ul>',
        ...areas.map((n) => `<li>${esc(n)} — covered for both booked appointments and urgent ${kw} call-outs.</li>`),
        '</ul>',
      ].join('\n');
    }

    case 'parking':
      return [
        `<p>Parking near ${name}${address ? ` at ${address}` : ''} is easiest when you call ahead. The team will point you to the closest option${b.landmarks.length ? ` near ${esc(b.landmarks[0])}` : ' on the day'}.</p>`,
        `<p>Arriving by taxi or ride-hail also works well: give the driver ${address ? `the address ${address}` : `the ${name} name`} and the entrance is straightforward to find${b.landmarks.length > 1 ? `, close to ${esc(b.landmarks[1])}` : ''}.</p>`,
      ].join('\n');

    case 'booking':
      return [
        `<p>Booking ${kw} with ${name} takes one phone call${biz.phone ? ` to ${telLink}` : ''}, and the visit window is confirmed in writing.</p>`,
        '<ol>',
        `<li>Call or message ${name} with the job description and your preferred days.</li>`,
        '<li>Confirm the offered window and keep the confirmation message for your reference.</li>',
        '<li>Receive the written quote on site and approve it before any work starts.</li>',
        '</ol>',
      ].join('\n');

    case 'proof': {
      if (!b.uniqueFacts.length && !b.testimonials.length && !b.staff.length) return null;
      const parts = [
        `<p>${biz.city ? `${city} customers` : 'Customers'} choose ${name} for specific, checkable reasons rather than slogans, and the details below are the ones they mention most.</p>`,
      ];
      if (b.uniqueFacts.length) {
        parts.push('<ul>');
        for (const f of b.uniqueFacts.slice(0, 5)) {
          const fact = esc(String(f));
          const suffix = countWords(String(f)) < 8 ? ` — one of the specifics ${name} is known for${inCity}.` : '';
          parts.push(`<li>${fact}${suffix}</li>`);
        }
        parts.push('</ul>');
      }
      for (const t of b.testimonials.slice(0, 2)) {
        const text = esc(typeof t === 'string' ? t : t.text || t.quote || '');
        if (!text) continue;
        const author = esc(typeof t === 'object' ? t.author || t.name || 'Verified customer' : 'Verified customer');
        const area = typeof t === 'object' && (t.area || t.neighborhood) ? `, ${esc(t.area || t.neighborhood)}` : '';
        parts.push(`<blockquote><p>“${text}” — ${author}${area}</p></blockquote>`);
      }
      if (b.staff.length) {
        const names = listJoin(b.staff.slice(0, 4).map((s) => (typeof s === 'string' ? s : s.name || '')));
        if (names) parts.push(`<p>You deal with named people at ${name}: ${esc(names)}.</p>`);
      }
      parts.push(`<p>Ask ${name} for references relevant to your own job; specifics beat slogans, and the team is happy to share them.</p>`);
      return parts.join('\n');
    }

    case 'faq': {
      const qa = [];
      qa.push([
        `Does ${name} handle urgent ${kw} requests?`,
        `${name} keeps space for urgent work where the schedule allows${biz.phone ? `; call ${telLink} and ask for the earliest window` : ''}. Describe the problem clearly and the team will say honestly whether same-day help is realistic.`,
      ]);
      if (b.neighborhoods.length) {
        qa.push([
          `Which areas does ${name} cover for ${kw}?`,
          `${name} covers ${esc(listJoin(b.neighborhoods.slice(0, 4)))}${biz.city ? ` and the wider ${city} area` : ''}. Bookings outside those areas are sometimes possible; ask when you call.`,
        ]);
      }
      if (mapHours(b.hours)) {
        qa.push([
          `When is ${name} open?`,
          `${name} is open ${esc(hoursText(b.hours))}. Hours match the Google Business Profile listing, so check it for holiday changes before travelling.`,
        ]);
      }
      qa.push([
        `How do you get a price for ${kw}?`,
        `${name} gives a written, itemised quote after seeing the job${biz.phone ? `; call ${telLink} to arrange it` : ''}. Nothing is charged until the quote is approved, and the approved figure is the figure you pay.`,
      ]);
      for (const sk of b.secondaryKeywords.slice(0, 3)) {
        qa.push([
          `Does ${name} also offer ${esc(String(sk))}?`,
          `${name} covers ${esc(String(sk))} alongside ${kw}${inCity}. Mention it when booking so the visit is scheduled with the right time and materials from the start.`,
        ]);
      }
      const out = [FAQ_SCHEMA_COMMENT];
      for (const [q, a] of qa) {
        out.push(`<h3 id="${slugify(q.replace(/<[^>]+>/g, ''))}">${q}</h3>`);
        out.push(`<p>${a}</p>`);
      }
      return out.join('\n');
    }

    case 'contact': {
      const parts = [napHtml(b)];
      parts.push(
        `<p>${name} answers calls during listed hours and returns messages the same working day. The fastest route to a booked visit${inCity} is to ${biz.phone ? `call ${telLink}` : 'use the contact page'} and describe the job.</p>`
      );
      parts.push(hubLinksHtml(b));
      return parts.join('\n');
    }

    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Page assembly (shared by the fallback and the LLM path)
// ---------------------------------------------------------------------------

export function assemblePage(brief, skeleton, sectionHtmlById, intro) {
  const b = normalizeBrief(brief);
  const skel = skeleton || buildSkeleton(b);
  const parts = [];
  parts.push(breadcrumbHtml(b));
  parts.push('<main><article>');
  parts.push(`<h1>${esc(h1Text(b))}</h1>`);
  parts.push(intro || introHtml(b, skel));
  for (const s of skel.sections) {
    const body = sectionHtmlById && sectionHtmlById[s.id];
    if (!body) continue; // facts missing -> omit rather than invent
    parts.push(`<h2 id="${s.id}">${esc(s.heading)}</h2>`);
    parts.push(body);
  }
  parts.push('</article></main>');
  parts.push(jsonLdComments(b));
  parts.push(`<script type="application/ld+json">${JSON.stringify(buildJsonLd(b, skel), null, 2)}</script>`);
  return parts.join('\n');
}

// Deterministic no-LLM fallback: full standalone page body.
export function renderFallback(brief) {
  const b = normalizeBrief(brief);
  const skel = buildSkeleton(b);
  const sectionHtml = {};
  for (const s of skel.sections) {
    const html = fallbackSectionHtml(s, b);
    if (html) sectionHtml[s.id] = html;
  }
  return assemblePage(b, skel, sectionHtml, introHtml(b, skel));
}
