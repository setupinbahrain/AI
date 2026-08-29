// src/audit/checkers/local.js
// On-site local-SEO checkers (engineer 2, ids 144–219 and 233–271): NAP
// hygiene, phone formats, location-page architecture, near-duplicate location
// content, embedded maps, linking architecture — plus deeply enriched
// needs_data evidence for every GBP/dashboard/grid check so the report always
// teaches the exact threshold, factor score and method.
// Contract: export const checkers = { [id]: async (ctx) => CheckResult|CheckResult[] }
// ctx = { crawl, registryEntry, options, helpers: {pages, homepage, norm, sameSite}, results }

const AFFECTED_CAP = 50;

// ---------------------------------------------------------------------------
// Generic helpers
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

function bizOf(ctx) {
  const b = ctx && ctx.options && ctx.options.business;
  return b && typeof b === 'object' ? b : null;
}

function phoneDigits(s) {
  let v = String(s || '');
  if (/^tel:/i.test(v)) v = v.replace(/^tel:/i, '');
  try { v = decodeURIComponent(v); } catch { /* keep raw */ }
  let d = v.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  return d;
}

function sameDigits(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 7) return false;
  return a.endsWith(b) || b.endsWith(a);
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

const LB_TYPE_RE = /LocalBusiness|Dentist|Plumber|Electrician|Attorney|Restaurant|Store$|AutoRepair|MedicalBusiness|LegalService|HomeAndConstructionBusiness|ProfessionalService|HealthAndBeautyBusiness|FinancialService|HVACBusiness/;

function localBusinessNodes(doc) {
  return jsonLdNodes(doc).filter((n) => nodeTypes(n).some((t) => LB_TYPE_RE.test(t)));
}

// ---------------------------------------------------------------------------
// Location-page model
// ---------------------------------------------------------------------------

const LOC_DIR_RE = /(^|\/)(locations?|branches?|stores?|offices?|clinics?|showrooms?|areas-we-serve|service-areas?)(\/|$)/i;
const LOC_HUB_RE = /^\/(locations?|branches?|stores?|offices?|clinics?|showrooms?|areas-we-serve|service-areas?)\/?$/i;

function locationLeafPages(ctx) {
  return htmlPages(ctx).filter((p) => {
    const path = pathOf(p.url);
    return LOC_DIR_RE.test(path) && !LOC_HUB_RE.test(path);
  });
}

function locationHubPage(ctx) {
  return htmlPages(ctx).find((p) => LOC_HUB_RE.test(pathOf(p.url))) || null;
}

// ---------------------------------------------------------------------------
// 5-gram shingle Jaccard similarity (local copy — do not import other checkers)
// ---------------------------------------------------------------------------

function normalizeForShingles(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s؀-ۿ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4000);
}

function shingleSet(text, n = 5) {
  const words = normalizeForShingles(text);
  const set = new Set();
  for (let i = 0; i + n <= words.length; i++) {
    set.add(words.slice(i, i + n).join(' '));
  }
  return set;
}

function jaccard(a, b) {
  if (!a || !b || !a.size || !b.size) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let inter = 0;
  for (const x of small) if (large.has(x)) inter += 1;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}

function pairwiseSimilarity(pages, cap = 12) {
  const list = pages.slice(0, cap).map((p) => ({ page: p, set: shingleSet(p.doc.text || '') }));
  const pairs = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      pairs.push({ a: list[i].page, b: list[j].page, sim: jaccard(list[i].set, list[j].set) });
    }
  }
  return pairs;
}

// ---------------------------------------------------------------------------
// NAP extraction across pages
// ---------------------------------------------------------------------------

function napAcrossPages(ctx) {
  const phones = new Map(); // exact string -> count
  const addresses = new Map();
  const perPagePhones = [];
  for (const p of htmlPages(ctx)) {
    const nc = (p.doc && p.doc.napCandidates) || {};
    const pagePhones = uniq((nc.phones || []).map((x) => collapseWs(x)).filter(Boolean));
    const pageAddrs = uniq((nc.addressesText || []).map((x) => collapseWs(x).slice(0, 140)).filter(Boolean));
    for (const ph of pagePhones) phones.set(ph, (phones.get(ph) || 0) + 1);
    for (const ad of pageAddrs) addresses.set(ad, (addresses.get(ad) || 0) + 1);
    perPagePhones.push({ page: p, phones: pagePhones, addresses: pageAddrs });
  }
  return { phones, addresses, perPagePhones };
}

function normAddr(s) {
  return collapseWs(String(s || '').toLowerCase().replace(/[.,;:#()'"\/\\-]+/g, ' '));
}

// ===========================================================================
// Checkers
// ===========================================================================

export const checkers = {};

// ---------------------------------------------------------------------------
// Enriched needs_data evidence for every dashboard/tool-bound check.
// Each entry states the exact threshold / factor score / policy date from the
// 2026 source and, where possible, an on-site signal we CAN observe.
// ---------------------------------------------------------------------------

function siteBrand(ctx) {
  const biz = bizOf(ctx);
  if (biz && biz.name) return collapseWs(biz.name);
  const home = htmlPages(ctx)[0];
  const t = home && home.doc && home.doc.title ? String(home.doc.title.text || '') : '';
  const parts = t.split(/\s*[|–—-]\s*/).filter(Boolean);
  return parts.length ? collapseWs(parts[parts.length - 1]) : null;
}

function observedPhones(ctx, cap = 4) {
  const { phones } = napAcrossPages(ctx);
  return [...phones.keys()].slice(0, cap);
}

function socialLinksOnSite(ctx) {
  const found = new Set();
  const RE = [
    ['Facebook', /facebook\.com/i], ['Instagram', /instagram\.com/i],
    ['LinkedIn', /linkedin\.com/i], ['YouTube', /youtube\.com|youtu\.be/i],
    ['X/Twitter', /twitter\.com|x\.com\//i], ['TikTok', /tiktok\.com/i],
  ];
  for (const p of htmlPages(ctx)) {
    for (const l of (p.doc && p.doc.links) || []) {
      const href = String(l.href || '');
      for (const [name, re] of RE) if (re.test(href)) found.add(name);
    }
  }
  return [...found];
}

const ND = {
  144: (ctx) => `Requires GBP dashboard + a storefront photo. Rules: business name ≤100 chars; GBP name === storefront signage === website logo/footer, diffed character-by-character. Keywords-in-name scores #3 in the 2026 factor study, but any descriptor not on the physical sign is a guidelines violation and a revert/suspension vector. On-site brand observed: "${siteBrand(ctx) || 'unknown'}" — compare this exact string against the GBP name and the signage photo.`,
  145: () => 'Requires GBP + 3-pack competitor data. Method (not guesswork): pull the top 3 in the 3-pack for your money keyword, extract each primary category via the PlePer Chrome extension or GMBspy, tally, set yours to the modal category. Primary category is ranking factor #1 (score 227). Pick the NARROWEST accurate one — broad categories dilute relevance.',
  146: () => 'Requires GBP dashboard. Up to 9 additional categories (10 total); additional categories are factor #8 (score 173). Every secondary must be genuinely offered. Change ONE category at a time and measure with a 7×7 grid scan before and 14 days after (see 264–271 for grid method) — simultaneous edits make attribution impossible (270).',
  147: () => 'Requires GBP dashboard review: removing a WRONG secondary category is worth as much as adding a right one — a wrong category drags relevance matching for every query in that category\'s cluster. Audit each secondary against actual service delivery.',
  148: (ctx) => { const biz = bizOf(ctx); return `Requires GBP + knowledge of the physical location. "Physical address in the search city" is factor #4 (score 213): if target city ≠ address city you are STRUCTURALLY capped — no on-page work substitutes. The address must be real, staffed and signed. Declared business city: ${biz && biz.city ? '"' + biz.city + '"' : 'not provided (set options.business.city)'}; verify it equals the city you want to rank in.`; },
  149: () => 'Requires GBP dashboard: for STOREFRONTS the address must be visible, not hidden — "address visible" is factor #7 (score 176). The inverse holds for pure service-area businesses (see 197: showing an SAB address is the top suspension-risk factor, 105). Decide storefront-vs-SAB first, then set visibility accordingly.',
  150: (ctx) => { const a = observedPhones(ctx); const { addresses } = napAcrossPages(ctx); const s = [...addresses.keys()].slice(0, 2); return `Requires GBP dashboard: suite/unit goes in Address Line 2, written exactly "Suite 200" — never "Ste. 200" or "#200" appended to Line 1. Virtual offices, coworking hot desks and mailbox stores = automatic removal. On-site address text observed: ${s.length ? s.map((x) => '"' + x.slice(0, 60) + '"').join(' | ') : 'none found (see check 180)'}${a.length ? '' : ''} — make the GBP entry match the canonical NAP doc (174) character-for-character.`; },
  151: () => 'Requires Google Maps: map pin must sit at the CUSTOMER ENTRANCE, not the parcel centroid — pin accuracy is factor #10 (score 165). Verify by requesting driving directions from 3 points inside your radius and confirming each route ends at the door. Misplaced pins cost 1–3 grid positions in dense blocks.',
  152: (ctx) => { const hasHours = htmlPages(ctx).some((p) => localBusinessNodes(p.doc).some((n) => n.openingHoursSpecification || n.openingHours)); return `Requires GBP Performance data: hours must be accurate AND open during peak query hours — "open at time of search" is the NEW #5 factor (score 189), and "proper hours set" jumped 64 positions to #21 in 2026. Pull the GBP query-time distribution and overlay your open window: if 30%+ of query volume falls outside opening hours you are invisible for that share. On-site signal: openingHoursSpecification in schema ${hasHours ? 'present — keep it byte-consistent with GBP' : 'ABSENT — add it (also factor-relevant via consistency)'}.`; },
  153: () => 'Requires GBP dashboard: special hours populated 12 months forward (set a quarterly cron/reminder). Missing special hours around holidays trigger the "Hours may differ" suppression label, which measurably depresses conversion actions.',
  154: () => 'Requires GBP dashboard: populate every "More hours" set the category offers — Delivery, Takeout, Drive-through, Senior hours, Kitchen, Pickup. Each unlocks eligibility for time-filtered and attribute-filtered impressions.',
  157: () => 'Requires GBP + GA4: UTM-tag every GBP link — website: ?utm_source=google&utm_medium=organic&utm_campaign=gbp_website&utm_content=<location_slug>; booking link: gbp_booking; menu link: gbp_menu; each post: gbp_post_<yyyymm>. Validate GBP "Website clicks" vs GA4 sessions monthly — over 20% variance means the tagging or the GBP link broke.',
  158: () => 'Requires GBP dashboard: description uses all 750 chars but only ~250 render before "Read more" — primary service + city must appear INSIDE the first 250, as prose. Keyword-stuffing the description is a scored NEGATIVE (factor 21). Budget across the full 750: 1 exact-match term, 2–3 semantic variants, 1–2 city mentions. No URLs, no phone numbers, no price language (all violations).',
  159: () => 'Requires GBP + WHOIS + registration records: the GBP opening date must match domain WHOIS creation, first citation date, and business registration. Mismatched dates are a re-verification suspension trigger — align them before any re-verification event, not after.',
  160: () => 'Requires GBP dashboard: set EVERY applicable attribute (accessibility, payments, amenities, service options, planning, identity). Identity attributes surface as Maps filter chips — free eligibility whenever a user filters; an unset attribute is a silent exclusion from that filtered result set.',
  161: (ctx) => { const svc = htmlPages(ctx).filter((p) => /(^|\/)services?(\/|$)/i.test(pathOf(p.url))).length; return `Requires GBP dashboard: add Google's PREDEFINED services first — they map to Google's own taxonomy, and predefined services jumped from #81 to #22 in the 2026 factor study while "keywords in GBP services" rose 75 positions. Then add custom services. Each description ≤300 chars containing service term + city. On-site signal: ${svc} service page(s) crawled — mirror that service list in GBP.`; },
  162: () => 'Requires GBP + competitor profiles: service count must be ≥ the competitor median for your category, and "keywords in GBP service descriptions" is the #2 CONVERSION factor (score 93). Count the 3-pack winners\' services and match or exceed.',
  163: () => 'Requires GBP dashboard: Products spec — name ≤58 chars, description ≤1,500 chars, price or price range set, image ≥720×720. Service businesses should use Products for packaged offerings (fixed-price bundles) — the Products carousel is prime profile real estate.',
  164: () => 'Do NOT build a Q&A seeding workflow — the GBP Q&A feature is GONE. Migrate seeded answers into: 300-char service descriptions, the 750-char business description, photo captions, an on-page FAQ block on the location page, and topical prompts to reviewers (187). "Ask Maps" now synthesizes answers from reviews, description, services and attributes — those surfaces ARE your Q&A.',
  165: () => 'Requires GBP dashboard + a mobile device: booking link via a Google-supported reservation partner where one exists (renders the native Book button); otherwise a manual appointment URL. Verify the button actually renders on mobile Maps — desktop rendering does not guarantee it.',
  166: (ctx) => { let wa = 0; for (const p of htmlPages(ctx)) wa += ((p.doc && p.doc.waLinks) || []).length; return `Requires GBP dashboard: WhatsApp contact option (added to GBP April 2026) — enable it if your market uses WhatsApp. On-site signal: ${wa} wa.me/WhatsApp link(s) found on crawled pages${wa ? ' — the market clearly uses it; switch it on in GBP too' : ''}.`; },
  167: () => 'Requires GBP dashboard: Google AUTO-GENERATES menus from photos/PDFs since April 2026 and you inherit its OCR mistakes — audit the auto-extracted menu item by item, then upload a clean structured menu to override it. Also keep the menu as crawlable HTML on-site (check 411).',
  168: (ctx) => { const s = socialLinksOnSite(ctx); return `Requires GBP dashboard: populate ALL social profile slots — "social profiles linked to GBP" is the #5 conversion factor (score 85). On-site social links observed (candidates to add in GBP): ${s.length ? s.join(', ') : 'none found — add social links to the site footer as well'}.`; },
  169: () => 'Requires GBP activity log: owner activity frequency is the #3 CONVERSION factor (score 92). Log in and make a real edit or upload at least WEEKLY (photo, post, service tweak, Q&A-surface content). Audit cadence via the GBP activity log — gaps over 2 weeks show up in the factor data.',
  170: () => 'Diagnosis check requiring a geo-grid tool: Proximity is factor #2 (score 225) and is NOT directly controllable. The only legitimate order of operations: (1) pin at the entrance (151), (2) quantify radial decay with a 9×9 grid BEFORE promising anything, (3) legitimate additional locations inside the target city — real, staffed, signed, (4) accept the cap and compete on prominence (172) to widen the radius. Anything else sold as a "proximity fix" is fiction.',
  171: () => 'Requires GBP: Relevance levers RANKED — primary category (145) → name terms (144) → additional categories (146) → services (161) → description (158) → attributes (160) → landing-page title/H1/content (216/214, audited on-site by this tool). Relevance is the only pillar you can max out in a week — do it first, in this order.',
  172: () => 'Requires review/link/engagement data: Prominence levers RANKED — review count + rating + velocity (182–184) → links to the location page (233) → mentions/citations (236) → behavioral engagement (242–246) → press. Prominence is what expands your ranking RADIUS — it is the answer when you rank at the pin but collapse 2km out (173).',
  173: () => 'Requires a geo-grid scan (Local Falcon / BrightLocal / Places Scout): the diagnostic split that must precede all local work. Rank poorly AT the pin = relevance problem or a penalty; rank #1 at the pin but collapse 2km out = prominence problem. Never work both blind — the two remediation tracks share almost nothing.',
  175: () => 'Requires BrightLocal Citation Tracker AND Whitespark Local Citation Finder run on the same seed data (neither has full coverage alone). Log every result to a sheet: Platform | URL | Current NAP | Correct? | Owner? | Fix method | Status. This baseline is the prerequisite for 177/178/181.',
  176: (ctx) => { const ph = observedPhones(ctx, 2); return `Requires manual Maps searches: search Google Maps for (1) your phone number${ph.length ? ' — observed on-site: ' + ph.join(', ') : ''}, (2) your exact address, (3) brand + city. Any second listing = duplicate GBP: duplicates split review equity and can suppress the primary listing entirely. Merge/remove via GBP support.`; },
  177: () => 'Requires citation-service accounts: submit to aggregators Data Axle, Foursquare, Localeze for long-tail propagation, but prefer PERMANENT manual placements on tier-1 sites — Yext-style listings are RENTED and revert when you cancel. Budget accordingly: manual tier-1 once, aggregators for the tail.',
  178: () => 'Requires the 175 audit sheet: ≥40 live, NAP-consistent tier-1 citations before this line item closes — Apple Business, Bing Places, Yelp, Facebook, Nextdoor, BBB, Yellow Pages, chamber of commerce, plus every vertical directory for your category. Count only LIVE and CONSISTENT ones; a wrong-NAP citation is negative value (174).',
  181: (ctx) => { const biz = bizOf(ctx); return `Applies after any address change: search Google for "<old address>" in quotes and clear EVERY stale citation BEFORE the new address propagates — Google resolves conflicting entity data against you, and the conflict window is when rankings drop. ${biz && biz.address ? 'Current declared address: "' + String(biz.address).slice(0, 60) + '".' : 'Declare the canonical address in options.business.address so future audits can diff.'}`; },
  182: () => 'Requires 3-pack competitor data: pull the review count of every business in the 3-pack for your target query and set the 90-day target at PACK MEDIAN + 20%. Review quantity is factor #9 (score 170). A target set without the pack median is a guess.',
  183: () => 'Requires GBP: rating floor ≥4.5 — rating is factor #6 (score 181). Below 4.2 users exclude you even when you rank (the listing renders, the click goes elsewhere). Recovery order: fix the operational cause, respond to every negative (188), then volume (182) dilutes.',
  184: () => 'Requires review-timeline data: velocity must be steady, never bursty — flat-or-rising line, no month at 0, no month above 4× the trailing average. Bursts trip the Gemini-based pre-publication review filter Google deployed April 16 2026, and filtered reviews silently vanish.',
  185: () => 'Requires review-request workflow audit against the April 17 2026 policy: NOW BANNED — staff review quotas ("3 reviews per tech per week") and asking customers to name a specific employee (if your SMS template says "mention your technician by name", delete it today). STILL banned: review gating, incentives of any kind, review swaps, employees reviewing their own employer.',
  186: () => 'Requires GBP + your request funnel: request reviews at point of service completion via SMS with a single tap to https://search.google.com/local/writereview?placeid=<PLACE_ID> (or the GBP short link). Benchmark: under 10% request-to-review conversion means the link or the timing is broken — fix the mechanics before adding volume.',
  187: () => 'Requires the last 50 reviews: you cannot script content, but you CAN prompt topically — "it\'d help others if you mentioned which service we did and the area you\'re in". Audit the last 50 reviews for service term + city; target ≥40% containing both. This directly feeds "Ask Maps" synthesis and Place Topics (248).',
  188: () => 'Requires GBP reviews dashboard: 100% response rate, within 24–48h (negatives within 24h). Since May 2026 replies pass through a MODERATION QUEUE before publishing — measure time-to-reply-PUBLISHED, not time-to-submit; a reply stuck in moderation is invisible to the next reader.',
  189: () => 'Requires reply-text audit: reply content must VARY — templated near-duplicate reply sets get flagged (and read as robotic to humans models quote). Run a near-duplicate check across your last 50 replies; rewrite any cluster above ~90% similarity.',
  190: () => 'Requires GBP dashboard: if you use GBP\'s AI reply suggestions, EDIT every one before sending — unedited suggestions produce exactly the near-duplicate reply pattern that 189 flags.',
  191: () => 'Requires review-distribution data: healthy distribution ≈ 80–90% five-star, 8–15% four-star, small tail. 200 reviews at a perfect 5.0 with zero 4-stars reads as manufactured — to Google\'s filter and to humans. Do not suppress honest 4-star reviews.',
  192: () => 'Requires review-media data: photo reviews carry more weight and render more prominently in the review panel. Target ≥15% of reviews containing media — prompt for it at the moment of service completion ("a before/after photo helps others").',
  193: () => 'Requires non-Google platform dashboards: ≥3 platforms with ≥10 reviews each and rating ≥4.0 — Yelp, Facebook, Tripadvisor, BBB, Angi, Thumbtack, Trustpilot, plus your vertical\'s platform. These feed Google\'s prominence assessment AND AI answers (ChatGPT\'s local pipeline cites Yelp and vertical platforms directly — see 404).',
  194: (ctx) => { const has = htmlPages(ctx).some((p) => jsonLdNodes(p.doc).some((n) => nodeTypes(n).some((t) => /AggregateRating/i.test(t)) || n.aggregateRating)); return `Policy check needing review-source knowledge: AggregateRating markup is allowed ONLY for reviews collected on your own site. Marking up GBP-sourced reviews as AggregateRating is a policy violation and manual-action risk. On-site signal: AggregateRating markup ${has ? 'IS present — verify the underlying reviews are first-party (collected on-site), not copied from GBP' : 'not found — nothing to verify'}.`; },
  195: () => 'Requires GBP support workflow: fake-review removal path — (1) flag via the review\'s three-dot menu, (2) wait 5 business days, (3) escalate through GBP Support, (4) then the Business Redressal Complaint Form with a spreadsheet of review URLs, reviewer profile URLs, and the specific policy clause each violates. Success rate rises sharply with documented evidence; single unsupported flags mostly fail.',
  196: () => 'Requires Maps app monitoring: emoji reactions on Maps reviews went live April 2026, and "quantity of reactions to photos/videos" is the #1 CONVERSION factor (score 100). Do not manipulate reactions — post media worth reacting to (208–210) and let the factor compound.',
  197: () => 'Requires knowing the business model: showing an address for a PURE service-area business is the single highest suspension-risk factor in the 2026 study (score 105). No staffed, signed, visitable location = hide the address in GBP. Yes, that forfeits factor #7 (address visible, 176) — it is the correct trade. Don\'t gamble a live profile against it.',
  198: () => 'Requires mapping every GBP you own: overlapping service areas across multiple profiles = suspension-risk score 102 (second highest in the study). Draw every profile\'s service area on one map and eliminate ALL overlap before doing anything else multi-location.',
  199: () => 'Requires GBP dashboard + Maps: max 20 service areas, defined by city/postal code/region — NOT radius — and the total boundary must sit within ~2 hours\' driving from base (exceeding it = suspension-risk score 82). Measure the farthest service-area centroid to base in Maps driving time and trim.',
  200: () => 'Requires business-model truth: a hybrid listing (storefront + service area) may show both ONLY if you genuinely serve walk-ins during posted hours. A storefront that never receives customers is an SAB wearing a costume — see 197 for the risk math.',
  201: () => 'Expectation-setting (needs grid data to verify locally): service areas do NOT meaningfully extend ranking radius — proximity to the pin still governs (170). Use service areas for eligibility and customer clarity; actual grid coverage expansion comes from prominence (172).',
  202: () => 'Requires GBP edit log: service-area edits take up to 48 hours to propagate — do NOT re-edit inside that window; every re-edit re-queues moderation review and can stack delays or trigger a manual look.',
  203: () => 'Requires GBP media library: photo freshness window tightened to ~30 days (May 2026) and photos now sort most-recent-first. Never allow a 30-day gap in owner-uploaded media — monthly minimum, weekly in competitive markets.',
  204: () => 'Requires GBP posts history: 1,500-char limit but only ~80–100 chars render before mobile truncation — front-load service + city in the first 80. Cadence 1–2 posts/week; Event/Offer titles ≤58 chars.',
  205: () => 'Requires multi-location GBP access: the April 2026 multi-location post scheduler tempts identical copy — VARY the copy per location. Identical posts across 40 locations is a duplicate-content pattern on the profile surface (same class of signal as 213 on the website).',
  206: () => 'Requires GBP posts + GA4: every post gets a CTA button with a UTM\'d destination (utm_campaign=gbp_post_<yyyymm>, see 157). A post with no measurable click is a post you cannot defend in the next budget conversation.',
  207: () => 'Anti-myth check (requires media-workflow audit): geotagged photos do NOT improve rankings — Google STRIPS EXIF on upload; no credible 2026 source supports geotagging tools, stop paying for them. What matters: real, original imagery. Stock and AI-GENERATED photos are now restricted, and AI-generated media carries a suspension-risk score of 45 in the 2026 study.',
  208: () => 'Requires GBP media library audit: photos JPG/PNG, 10KB–5MB, minimum 250×250 (recommended 720×720+), well-lit, no filters, no text overlays or watermarks on interior/exterior shots. Delete anything stock or AI-generated (see 207 — suspension-risk 45).',
  209: () => 'Requires GBP media library: all six categories populated — Logo, Cover, Exterior ≥3 (one showing signage AND entrance), Interior ≥5, At work/Team ≥5, Product. 2026 guidance also elevates 360° photos, virtual tours, and before/after sets.',
  210: () => 'Requires GBP media library: video specs ≤30s, ≤75MB, 720p+; upload at least 3. Video remains under-supplied in most local verticals — an easy differentiation while competitors ignore it.',
  211: () => 'Requires GBP dashboard: cover photo and logo are PREFERENCES, not guarantees — Google picks what displays. Set both correctly, then stop investing; the display choice is not yours to optimize.',
  233: (ctx) => { const n = locationLeafPages(ctx).length; return `Requires link-building data (Ahrefs/Semrush backlink index): build local links to the LOCATION PAGE, not just the homepage, wherever the linking context is local (local links are ~15% of pack weight). On-site: ${n} location page(s) exist as link targets${n ? ' (' + locationLeafPages(ctx).slice(0, 3).map((p) => shortPath(p.url)).join(', ') + ')' : ' — build them first (212)'}.`; },
  234: () => 'Requires the chamber directory listing: verify membership listing exists, the link is FOLLOWED (not nofollow/UGC), and the NAP on the listing matches the canonical string character-for-character (174).',
  235: () => 'Requires sponsorship outreach: local sponsorships in the $250–$2,000 range (youth sports, 5Ks, school fundraisers, food banks, theatre) are the highest-ROI local links available. Before paying, confirm the sponsor page actually carries a FOLLOWED link — many list sponsors as plain text or images.',
  236: () => 'Requires PR activity: pitch hiring milestones, new locations, community initiatives and expert commentary to city papers, local TV sites and the regional business journal. Even an UNLINKED brand+city mention counts — "mentions are the new link" for AI search per the 2026 study (and see 405 for the AI-side mirror of this check).',
  237: () => 'Requires directory outreach: geo-relevant directories — city business directory, neighborhood association, BID/downtown association, tourism board, regional trade association. These are relevance-weighted local links no national campaign can substitute.',
  238: () => 'Requires partner outreach: supplier/vendor/partner "where to buy" and "our partners" pages — high topical+local relevance, routinely overlooked, and usually free for the asking since the relationship already exists.',
  239: () => 'Process guardrail: SKIP scholarship link schemes and scaled "local resource page" outreach — both devalued and pattern-detectable. The budget belongs in 234–238 instead.',
  240: () => 'Requires Ahrefs Link Intersect or Semrush Backlink Gap: run it against the CURRENT 3-pack winners for your money keyword, filter to locally relevant referring domains, and match their local-domain RD count within 90 days. Without the intersect data this line item cannot be scoped — it tells you exactly which local domains link to every winner but not to you.',
  241: () => 'Requires Ahrefs (Site Explorer → Anchors) on the location page: exact-match anchors above ~10% of local links is a footprint that pattern-matches manipulation. Diversify to brand, brand+city and URL anchors; leave exact-match to occur naturally.',
  242: () => 'Requires GBP Performance export: download monthly — Searches (Direct/Discovery split), Calls, Messages, Bookings, Direction requests, Website clicks. GBP retains only a LIMITED history window: export on schedule or the trend data is gone forever.',
  243: () => 'Requires GBP Performance data: compute the map-pack CTR proxy = (Website clicks + Calls + Directions) ÷ total Searches, tracked month-over-month. Rising rank with falling engagement means the listing PRESENTATION (photos, reviews, attributes) is losing the click even while eligible.',
  244: () => 'Requires GBP Performance + grid data: direction requests are the strongest local-intent behavioral signal. Correlate direction-request trend with grid position changes — sudden direction-request drops often PRECEDE rank drops, making this your early-warning series.',
  245: () => 'Requires call tracking: instrument the GBP call button separately from website calls; track answer rate and after-hours miss rate. Google\'s AI now places calls to businesses on customers\' behalf (rolling out 2026) asking about pricing, availability, wait times, hours, inventory — an unanswered line degrades the data Google holds about you, not just the lost lead.',
  246: (ctx) => { const n = locationLeafPages(ctx).length; return `Requires GA4: filter sessions to utm_campaign=gbp_website (157) and compare engagement to site average — below average means the landing page is failing a click you already earned. On-site landing targets: ${n ? n + ' location page(s), audited for content depth by checks 214/407' : 'no location pages found — GBP website links likely point at the homepage (see 156/212)'}.`; },
  247: () => 'Requires staffing reality-check: enable GBP messaging ONLY if you can hold response time under 24h — Google surfaces average response time on the profile, and a slow badge converts worse than no messaging at all.',
  248: () => 'Requires GBP insights + review text: "Place topics" matching your keywords is the #4 conversion factor (score 89). Google extracts topics from review text — you influence them only through topical review prompting (187). Audit which topics your profile currently shows vs the ones you need.',
  249: () => 'Requires GBP verification flow: methods expanded May 2026 — call, text, or WhatsApp now alongside video, postcard, email and Search Console. Choose the LEAST invasive offered; save video verification (250) for when nothing else is offered.',
  250: () => 'Requires the physical location: video verification must be ONE unbroken daylight take showing (1) exterior signage with the name legible, (2) street/surroundings proving the location, (3) entering the building, (4) interior with branded equipment/inventory, (5) proof of management — keys, POS login, branded paperwork, or mail addressed to the business. No cuts, no zooming past required steps: edited videos fail.',
  251: () => 'Requires Google-account audit: the April 27 2026 mass-suspension wave was tied to user-ACCOUNT restrictions, not profile violations. The Google account that OWNS the profile must be in good standing, with current recovery email + phone and 2FA on — a restricted owner account takes down every profile it manages at once.',
  252: () => 'Requires GBP user list: the profile must be owned by a COMPANY-CONTROLLED Google account — never an employee\'s personal account, never the agency\'s. Owner role = business; Manager role = agency. Audit the user list quarterly and on every staff/agency change.',
  253: () => 'Suspension-recovery runbook (needs the suspension context): (1) STOP editing, (2) screenshot the pre-suspension state if available, (3) identify the trigger — recent edit, name/address/category change, SAB address exposure (197), (4) fix the underlying violation, (5) submit reinstatement with utility bill at the address, business licence, storefront photos with signage, lease, (6) if the first appeal fails, escalate via the GBP Community forum with a Product Expert.',
  254: () => 'Change-control rule (needs GBP edit log): NEVER change name + address + category simultaneously — one material edit at a time, 14 days apart (aligns with the grid-attribution window, 270). Bulk simultaneous edits are the most common SELF-INFLICTED suspension.',
  255: (ctx) => { const n = locationLeafPages(ctx).length; const { phones } = napAcrossPages(ctx); const dg = uniq([...phones.keys()].map(phoneDigits).filter((d) => d.length >= 7)); return `Requires multi-location GBP audit: bulk management once over 10 locations; per location — unique landing page, UNIQUE phone number, zero service-area overlap (198), location-specific photos. Shared phone numbers across locations is a duplicate-signal risk. On-site: ${n} location page(s), ${dg.length} distinct phone number(s) in site NAP text${n > 1 && dg.length === 1 ? ' — one number across multiple locations is exactly the shared-phone risk' : ''}.`; },
  256: () => 'Requires practitioner-listing audit: practitioner listings must carry the INDIVIDUAL\'s name; one practitioner cannot hold multiple listings at the same practice; a departing practitioner\'s listing gets REMOVED (marked as such), never repurposed for the replacement — repurposing merges two entities\' review histories, a violation.',
  257: () => 'Naming rule (needs registration documents): adding a city to the GBP business name ("Brand Austin") is a violation UNLESS it is the legal registered name. If competitors do it, that is reportable (258), not imitable.',
  258: () => 'Requires 3-pack + Street View + registration lookups: audit current 3-pack names against (a) the website logo, (b) the storefront on Street View, (c) business registration records. Any mismatch = keyword-stuffed name = reportable. REMOVING one spam competitor is often faster than out-ranking them.',
  259: () => 'Requires Street View + address intel: fake-location tells — residential house, empty lot or UPS Store at the pin; an address shared by 5+ businesses (virtual office); 24/7 hours in a category that cannot be 24/7. Document each tell with a screenshot for the 260 filing.',
  260: () => 'Requires evidence pack: the Business Redressal Complaint Form works when you BATCH 5–15 violations with Maps URLs, the specific policy clause violated, and evidence (Street View screenshots, registration records). Single unsupported reports are ignored.',
  261: () => '"Suggest an edit" is the lighter first path for obvious name stuffing — it needs only a Google account. If the edit is reverted, escalate to the Redressal form (260) with evidence.',
  262: () => 'Process check: log every spam report — date, method (suggest-edit vs redressal), target, outcome. Expect 30–50% success over 60–90 days; the log is what tells you whether to re-file or escalate.',
  263: () => 'Requires weekly monitoring: watch your own profile for hostile "Suggest an edit" attacks — competitors changing your hours or marking you permanently closed. GBP notifies on SOME edits but not all, so a weekly manual check (or API pull) of hours/status is the only reliable defense.',
  264: () => 'Requires a grid rank tracker: NEVER use single-point rank tracking for local — it reports a fiction (rank varies block by block). Use Local Falcon, BrightLocal Geo Grid, Places Scout, or ProMapRanker. All downstream local KPIs (267) depend on grid data.',
  265: () => 'Requires grid-tool config: grid by business type — dense urban storefront: 7×7 at 0.5–1 mi radius; suburban storefront: 9×9 at 3–5 mi; wide-territory SAB: 11×11 or 13×13 at 10–15 mi. The grid must extend to the EDGE of the territory you actually want, or you are measuring a rectangle you already win.',
  266: () => 'Grid math (needs your chosen radius/n): point spacing = (2 × radius) ÷ (n − 1). Tighter than ~0.1 mi wastes scan credits; wider than ~2 mi misses the ranking cliff. Choose density so the grid CAPTURES the transition zone from #1 to #10 — pushing that boundary outward is the whole game.',
  267: () => 'Requires grid-scan history: record every scan as ARP (mean rank across ranked points only — flattering), ATRP (mean across ALL points with unranked counted as 21+ — honest), and SoLV (% of points in the top 3). Track ATRP and SoLV as the PRIMARY KPIs — ARP hides coverage collapse because dropped points simply leave the average.',
  268: () => 'Requires rank-tracker config: 5–10 keywords per location — 1 head term, 3–5 service+city, 2–3 near-me variants. Scan weekly, same day, SAME TIME OF DAY: open/closed state is now ranking factor #5 (189/152), so time-of-day inconsistency corrupts the series.',
  269: () => 'Requires grid tool with competitor overlay: scan the top 3 competitors on the SAME grid and keyword set, overlay SoLV maps, and find the contested boundary — that boundary (not your strongest zone) is where incremental prominence work pays.',
  270: () => 'Change-attribution protocol (needs grid cadence): ONE variable per 14-day window — scan before, change one thing (category, hours, review push, content), scan at day 14. Multi-variable changes make the grid uninterpretable and every future decision a guess (see also 254).',
  271: () => 'Reporting rule (needs grid outputs): report in SoLV and ATRP with the heatmap image attached. A single-point "we rank #1" claim is unfalsifiable and untrue for ~90% of the territory — refuse to report it (264).',
};

for (const [idStr, build] of Object.entries(ND)) {
  const id = Number(idStr);
  checkers[id] = async (ctx) => {
    let evidence;
    try {
      evidence = build(ctx);
    } catch (err) {
      evidence = 'Requires external data. (Evidence builder error: ' + (err && err.message ? err.message : String(err)) + ')';
    }
    return R(id, 'needs_data', evidence);
  };
}

// ---------------------------------------------------------------------------
// 155 — phone format: local number visible, E.164 in tel:/schema, no toll-free
// ---------------------------------------------------------------------------

const E164_RE = /^\+[1-9]\d{6,14}$/;
const NANP_TOLLFREE_RE = /^1?(800|888|877|866|855|844|833)\d{7}$/;

checkers[155] = async (ctx) => {
  const pages = htmlPages(ctx);
  if (!pages.length) return R(155, 'needs_data', 'No crawled pages to inspect phone formats. Rule: local area code as primary (never toll-free); human format like (555) 123-4567 visible on-site; strict E.164 (+15551234567) in tel: links and schema.');
  const telLinks = new Map(); // raw tel value -> example page
  const visiblePhones = new Map();
  for (const p of pages) {
    for (const t of (p.doc && p.doc.telLinks) || []) {
      const v = collapseWs(String(t).replace(/^tel:/i, ''));
      if (v && !telLinks.has(v)) telLinks.set(v, p.url);
    }
    const nc = (p.doc && p.doc.napCandidates) || {};
    for (const ph of nc.phones || []) {
      const v = collapseWs(ph);
      if (v && !visiblePhones.has(v)) visiblePhones.set(v, p.url);
    }
  }
  const schemaPhones = new Map();
  for (const p of pages) {
    for (const n of localBusinessNodes(p.doc)) {
      if (n.telephone) {
        const v = collapseWs(String(n.telephone));
        if (v && !schemaPhones.has(v)) schemaPhones.set(v, p.url);
      }
    }
  }
  const problems = [];
  const affected = [];
  // Toll-free as the visible primary → fail
  const tollFree = [...visiblePhones.keys(), ...telLinks.keys(), ...schemaPhones.keys()]
    .filter((v) => NANP_TOLLFREE_RE.test(phoneDigits(v)));
  if (tollFree.length) {
    problems.push(`toll-free number used (${uniq(tollFree).slice(0, 3).join(', ')}) — local area code must be primary; toll-free strips the locality signal`);
    for (const [v, u] of visiblePhones) if (NANP_TOLLFREE_RE.test(phoneDigits(v))) affected.push({ url: u, note: `toll-free visible: ${v}` });
  }
  // tel: hrefs must be strict E.164
  const badTel = [...telLinks.entries()].filter(([v]) => {
    const cleaned = v.replace(/[\s().-]/g, '');
    return !E164_RE.test(cleaned);
  });
  for (const [v, u] of badTel) affected.push({ url: u, note: `tel: not E.164: "tel:${v}" (want tel:+<countrycode><number>, digits only)` });
  const badSchema = [...schemaPhones.entries()].filter(([v]) => !E164_RE.test(v.replace(/[\s().-]/g, '')));
  for (const [v, u] of badSchema) affected.push({ url: u, note: `schema telephone not E.164: "${v}"` });
  const metrics = { telLinks: telLinks.size, visiblePhones: visiblePhones.size, schemaPhones: schemaPhones.size, nonE164TelLinks: badTel.length, tollFreeNumbers: uniq(tollFree).length };
  if (tollFree.length) {
    return R(155, 'fail', `Toll-free number in primary NAP surfaces: ${uniq(tollFree).slice(0, 3).join(', ')} — GBP guidance and the 2026 factor data demand a LOCAL area code as primary. ${badTel.length ? badTel.length + ' tel: link(s) also break E.164.' : ''} Human-readable local format on-page, +E.164 in tel:/schema.`, affected, metrics);
  }
  if (badTel.length || badSchema.length) {
    return R(155, 'warn', `${badTel.length} tel: link(s) and ${badSchema.length} schema telephone value(s) are not strict E.164 (e.g. ${badTel[0] ? '"tel:' + badTel[0][0] + '"' : '"' + badSchema[0][0] + '"'}). Machine-readable slots need +<countrycode><digits> only; keep the human format for visible text.`, affected, metrics);
  }
  if (!telLinks.size && !visiblePhones.size && !schemaPhones.size) {
    return R(155, 'warn', 'No phone number found anywhere on the site (no tel: links, no visible phone text, no schema telephone) — a local business without a crawlable phone loses the call action everywhere.', [], metrics);
  }
  return R(155, 'pass', `Phone formats correct: ${telLinks.size} tel: link(s) in E.164, no toll-free primaries, ${visiblePhones.size} visible phone string(s).`, [], metrics);
};

// ---------------------------------------------------------------------------
// 156 — location landing pages resolve 200 with no redirect chain
// ---------------------------------------------------------------------------

checkers[156] = async (ctx) => {
  const locs = locationLeafPages(ctx);
  const home = htmlPages(ctx)[0];
  if (!locs.length) {
    return R(156, 'needs_data', `No location-specific landing pages found under /locations|/branches|/stores. The GBP "Website" field must point at the location-specific landing page (for multi-location) and resolve 200 with NO redirect chain — verify the GBP field target manually. ${home ? 'Homepage status ' + home.status + ' with ' + ((home.redirectChain || []).length) + ' redirect hop(s) is the only on-site proxy available.' : ''}`);
  }
  const bad = locs.filter((p) => p.status !== 200 || (Array.isArray(p.redirectChain) && p.redirectChain.length > 0));
  if (bad.length) {
    return R(156, 'fail', `${bad.length}/${locs.length} location page(s) do not resolve as a clean 200 (non-200 status or a redirect chain). The GBP website link must land directly — every redirect hop leaks click-through data and risks a mismatch flag.`, bad.map((p) => ({ url: p.url, note: `status ${p.status}, ${(p.redirectChain || []).length} redirect hop(s)` })), { locationPages: locs.length, failing: bad.length });
  }
  return R(156, 'pass', `All ${locs.length} location page(s) resolve 200 with zero redirect hops — valid GBP website-field targets. Confirm in the GBP dashboard that each profile's Website field points at its own location page, not the homepage.`, [], { locationPages: locs.length });
};

// ---------------------------------------------------------------------------
// 174 — canonical NAP: byte-identical footer NAP across pages + vs declared
// ---------------------------------------------------------------------------

checkers[174] = async (ctx) => {
  const pages = htmlPages(ctx);
  if (!pages.length) return R(174, 'needs_data', 'No crawled pages to compare NAP across. Rule: write the canonical NAP string once — exact to the character including punctuation, abbreviation style, suite formatting, phone formatting — and reference it in every submission. Inconsistency is a trust penalty (citations are only ~5% of weight, but variance actively hurts).');
  const { phones, addresses } = napAcrossPages(ctx);
  const biz = bizOf(ctx);
  const phoneVariants = [...phones.entries()].map(([v, c]) => ({ v, c }));
  const addrVariants = [...addresses.entries()].map(([v, c]) => ({ v, c }));
  const digitGroups = new Map();
  for (const { v, c } of phoneVariants) {
    const d = phoneDigits(v);
    if (d.length < 7) continue;
    const key = [...digitGroups.keys()].find((k) => sameDigits(k, d)) || d;
    if (!digitGroups.has(key)) digitGroups.set(key, []);
    digitGroups.get(key).push({ v, c });
  }
  const problems = [];
  const affected = [];
  // Same number written multiple ways
  for (const [, variants] of digitGroups) {
    if (variants.length > 1) {
      problems.push(`same phone written ${variants.length} ways: ${variants.map((x) => `"${x.v}" (${x.c}p)`).join(', ')}`);
    }
  }
  // Genuinely different numbers (beyond 2 = likely drift, 2 may be second line/branch)
  if (digitGroups.size > 2 && !(biz && biz.phone)) {
    problems.push(`${digitGroups.size} genuinely different phone numbers across pages — pick one canonical primary per location`);
  }
  // vs declared business NAP
  if (biz && biz.phone) {
    const declared = phoneDigits(biz.phone);
    const strays = phoneVariants.filter(({ v }) => { const d = phoneDigits(v); return d.length >= 7 && !sameDigits(d, declared); });
    if (strays.length) problems.push(`phone(s) differing from declared NAP "${biz.phone}": ${strays.map((x) => '"' + x.v + '"').slice(0, 4).join(', ')}`);
  }
  if (biz && biz.address && addrVariants.length) {
    const d = normAddr(biz.address);
    const anyMatch = addrVariants.some(({ v }) => { const n = normAddr(v); return n.includes(d) || d.includes(n) || d.split(' ').filter((t) => t.length > 2 && n.includes(t)).length >= Math.min(3, d.split(' ').filter((t) => t.length > 2).length); });
    if (!anyMatch) problems.push(`declared address "${String(biz.address).slice(0, 50)}" never appears in on-site address text`);
  }
  if (addrVariants.length > 3) {
    problems.push(`${addrVariants.length} distinct address strings on-site — more variants than a single-location footer should produce`);
  }
  for (const pr of problems) affected.push({ url: crawlOf(ctx).startUrl || '', note: pr });
  const metrics = { phoneVariants: phoneVariants.length, distinctPhoneNumbers: digitGroups.size, addressVariants: addrVariants.length };
  if (!phoneVariants.length && !addrVariants.length) {
    return R(174, 'warn', 'No NAP text found on any crawled page (no footer phone or address strings) — there is nothing to keep consistent, which is itself the problem (see 180). Publish the canonical NAP block in the footer sitewide.', [], metrics);
  }
  if (problems.length) {
    return R(174, 'fail', `NAP drift on-site — the canonical string must be byte-identical everywhere (punctuation, abbreviations, suite format, phone format): ${problems.slice(0, 3).join('; ')}. Fix the footer include once and every page inherits it; then propagate the same exact string to every citation (175).`, affected, metrics);
  }
  return R(174, 'pass', `On-site NAP is uniform: ${digitGroups.size || 'no'} phone number(s) each written one way, ${addrVariants.length} address string(s)${biz ? ', matching the declared business NAP' : ''}. Keep this exact string as the canonical reference for every citation submission.`, [], metrics);
};

// ---------------------------------------------------------------------------
// 179 — phone format consistency (human format consistent, E.164 in machine slots)
// ---------------------------------------------------------------------------

checkers[179] = async (ctx) => {
  const pages = htmlPages(ctx);
  if (!pages.length) return R(179, 'needs_data', 'No crawled pages. Rule: one consistent human-readable phone format across the public web, strict E.164 in machine-readable slots. Site-wide regex to replicate in Screaming Frog custom extraction: \\(?\\d{3}\\)?[-.\\s]?\\d{3}[-.\\s]?\\d{4}.');
  const { phones } = napAcrossPages(ctx);
  if (!phones.size) return R(179, 'warn', 'No visible phone strings found on any crawled page — publish the canonical phone (155/174) before consistency can be assessed.', [], { phoneVariants: 0 });
  const groups = new Map();
  for (const [v, c] of phones) {
    const d = phoneDigits(v);
    if (d.length < 7) continue;
    const key = [...groups.keys()].find((k) => sameDigits(k, d)) || d;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ v, c });
  }
  const multiFormat = [...groups.entries()].filter(([, vs]) => vs.length > 1);
  const biz = bizOf(ctx);
  const metrics = { distinctNumbers: groups.size, numbersWithMultipleFormats: multiFormat.length };
  const declared = biz && biz.phone ? phoneDigits(biz.phone) : null;
  const foreign = declared ? [...groups.keys()].filter((k) => !sameDigits(k, declared)) : [];
  if (declared && foreign.length && locationLeafPages(ctx).length <= 1) {
    return R(179, 'fail', `Genuinely different phone number(s) on-site beyond the declared NAP phone: ${foreign.map((k) => groups.get(k)[0].v).slice(0, 3).join(', ')} vs declared "${biz.phone}". Different numbers split the entity; multiple formats of one number are only a formatting bug.`, foreign.slice(0, 10).map((k) => ({ url: crawlOf(ctx).startUrl || '', note: `unexpected number ${groups.get(k)[0].v}` })), metrics);
  }
  if (multiFormat.length) {
    const detail = multiFormat.map(([, vs]) => vs.map((x) => `"${x.v}"`).join(' vs ')).slice(0, 3).join('; ');
    return R(179, 'warn', `Same number written in multiple surface formats: ${detail}. Standardize the human-readable format site-wide (and keep tel:/schema in E.164 — check 155); format drift on-site tends to leak into citations.`, [], metrics);
  }
  return R(179, 'pass', `Phone formatting consistent: ${groups.size} number(s), each written a single way site-wide.`, [], metrics);
};

// ---------------------------------------------------------------------------
// 180 — NAP in crawlable HTML text, not image-only / client-injected
// ---------------------------------------------------------------------------

checkers[180] = async (ctx) => {
  const pages = htmlPages(ctx);
  if (!pages.length) return R(180, 'needs_data', 'No crawled pages. Rule: NAP must live in crawlable HTML text — not an image, not client-side injected (verify in Screaming Frog text-only mode / raw HTML).');
  const { phones, addresses } = napAcrossPages(ctx);
  const biz = bizOf(ctx);
  const hasPhoneText = phones.size > 0;
  const hasAddrText = addresses.size > 0;
  const metrics = { phoneStringsFound: phones.size, addressStringsFound: addresses.size };
  if (hasPhoneText && hasAddrText) {
    return R(180, 'pass', `NAP present as crawlable HTML text in the raw (non-rendered) markup: ${phones.size} phone string(s) and ${addresses.size} address string(s) extracted by regex from fetched HTML — not image-only, not JS-injected.`, [], metrics);
  }
  const missing = [!hasPhoneText && 'phone', !hasAddrText && 'address'].filter(Boolean).join(' and ');
  const status = biz && (biz.phone || biz.address) ? 'fail' : 'warn';
  return R(180, status, `No ${missing} found in crawlable HTML text on any of ${pages.length} pages${biz ? ` although the business declares ${biz.phone ? 'phone ' + biz.phone : ''}${biz.phone && biz.address ? ' and ' : ''}${biz.address ? 'an address' : ''}` : ''} — the NAP is likely an image or client-side injected, which citations, Google and AI engines cannot read. Put the canonical NAP block (174) in the footer as plain HTML text on every page.`, [], metrics);
};

// ---------------------------------------------------------------------------
// 212 — location-page inventory: 200, indexable, in sitemap
// ---------------------------------------------------------------------------

function sitemapLocSet(ctx) {
  const norm = normOf(ctx);
  const set = new Set();
  for (const sm of crawlOf(ctx).sitemaps || []) {
    for (const e of (sm && sm.entries) || []) {
      if (e && e.loc) set.add(norm(e.loc));
    }
  }
  return set;
}

function isNoindexed(page) {
  const mr = page && page.doc ? page.doc.metaRobots : null;
  if (mr && (mr.noindex === true || /\bnoindex\b|\bnone\b/i.test(String(mr.content || '')))) return true;
  const xrt = [page && page.headers ? page.headers['x-robots-tag'] : null, page && page.doc ? page.doc.xRobotsTag : null].filter(Boolean).join(',');
  return /\bnoindex\b|\bnone\b/i.test(xrt);
}

checkers[212] = async (ctx) => {
  const locs = locationLeafPages(ctx);
  const hub = locationHubPage(ctx);
  if (!locs.length && !hub) {
    return R(212, 'needs_data', 'No /locations|/branches|/stores URLs found in the crawl. Multi-location businesses need one indexable page per location at /locations/<city>-<state>/ — and each GBP profile\'s Website field must resolve 200 to its page with no redirect. If this is a single-location business, the homepage/contact page serves the role: confirm the GBP website URL resolves 200 without redirecting.');
  }
  const smSet = sitemapLocSet(ctx);
  const norm = normOf(ctx);
  const problems = [];
  for (const p of locs) {
    const issues = [];
    if (p.status !== 200) issues.push(`status ${p.status}`);
    if ((p.redirectChain || []).length) issues.push(`${p.redirectChain.length} redirect hop(s)`);
    if (isNoindexed(p)) issues.push('noindexed');
    if (smSet.size && !smSet.has(norm(p.url))) issues.push('missing from sitemap');
    if (issues.length) problems.push({ url: p.url, note: issues.join('; ') });
  }
  const metrics = { locationPages: locs.length, hubPresent: Boolean(hub), problems: problems.length, sitemapUrls: smSet.size };
  if (problems.length) {
    return R(212, 'fail', `${problems.length}/${locs.length} location page(s) fail the inventory bar (200 + indexable + in sitemap): ${problems[0].note} on ${shortPath(problems[0].url)}${problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}.`, problems, metrics);
  }
  return R(212, 'pass', `${locs.length} location page(s) all resolve 200, indexable${smSet.size ? ', present in the sitemap' : ' (no sitemap entries to verify against)'}${hub ? ', with a locations hub at ' + shortPath(hub.url) : ''}.`, [], metrics);
};

// ---------------------------------------------------------------------------
// 213 — near-duplicate location pages (5-gram shingle Jaccard > 0.90 = FAIL)
// ---------------------------------------------------------------------------

checkers[213] = async (ctx) => {
  const locs = locationLeafPages(ctx).filter((p) => (p.doc.wordCount || 0) >= 50);
  if (locs.length < 2) {
    return R(213, locs.length ? 'pass' : 'not_applicable',
      locs.length
        ? 'Only one location page with substantive text — no pair to compare. Keep future location pages under 90% similarity: the March 2026 core update explicitly targeted thin templated location pages (a live demotion vector, not theoretical).'
        : 'No location pages found — near-duplicate rule does not bind. When they are built, keep every pair under 90% similarity (March 2026 core update demotion vector).');
  }
  const pairs = pairwiseSimilarity(locs, 12);
  const dupes = pairs.filter((x) => x.sim > 0.9);
  const worst = pairs.reduce((a, b) => (a && a.sim >= b.sim ? a : b), null);
  const metrics = { locationPages: locs.length, pairsCompared: pairs.length, pairsOver90pct: dupes.length, worstSimilarityPct: worst ? Math.round(worst.sim * 100) : 0 };
  if (dupes.length) {
    return R(213, 'fail',
      `${dupes.length} location-page pair(s) exceed 90% textual similarity (5-gram shingle Jaccard) — e.g. ${shortPath(dupes[0].a.url)} vs ${shortPath(dupes[0].b.url)} at ${Math.round(dupes[0].sim * 100)}%. The March 2026 core update explicitly targeted thin templated location pages: this is a LIVE demotion vector. Rewrite each page with location-unique content (staff, testimonials, landmarks, directions — check 214) until every pair is under 90%.`,
      dupes.slice(0, AFFECTED_CAP).map((x) => ({ url: x.a.url, note: `${Math.round(x.sim * 100)}% similar to ${shortPath(x.b.url)}` })), metrics);
  }
  return R(213, 'pass', `All ${pairs.length} location-page pair(s) below the 90% near-duplicate threshold (worst: ${worst ? Math.round(worst.sim * 100) : 0}%${worst ? ` between ${shortPath(worst.a.url)} and ${shortPath(worst.b.url)}` : ''}).`, [], metrics);
};

// ---------------------------------------------------------------------------
// 214 — per-location content minimums
// ---------------------------------------------------------------------------

checkers[214] = async (ctx) => {
  const locs = locationLeafPages(ctx);
  if (!locs.length) return R(214, 'not_applicable', 'No location pages found. Per-location minimums when built: ≥600 genuinely unique words, staff names and photos, location-specific testimonials, real landmarks and neighborhoods, parking/transit instructions, service nuances.');
  const results = [];
  for (const p of locs) {
    const t = String(p.doc.text || '');
    const wc = p.doc.wordCount || 0;
    const missing = [];
    if (wc < 600) missing.push(`only ${wc} words (<600)`);
    if (!/staff|team|technician|doctor|dentist|specialist|meet (our|the)|dr\.|manager/i.test(t)) missing.push('no staff mention');
    if (!/testimonial|review|“[^”]{20,}”|"[^"]{20,}"|what our (customers|clients)/i.test(t)) missing.push('no location testimonial');
    if (!/neighborhood|neighbourhood|district|landmark|near |located (in|on|at|near)|next to|opposite|behind|across from|minutes? from/i.test(t)) missing.push('no neighborhood/landmark language');
    if (!/parking|park(ing)? (lot|garage)|valet|transit|bus|metro|train|tram|exit \d|highway|hwy/i.test(t)) missing.push('no parking/transit info');
    if (missing.length) {
      const status = wc < 600 ? 'fail' : 'warn';
      results.push(R(214, status, `${shortPath(p.url)}: ${missing.join('; ')}. Per-location minimum (2026, post-March-core-update): ≥600 genuinely unique words with staff names/photos, location-specific testimonials, real landmarks/neighborhoods, parking/transit instructions, service nuances.`, [{ url: p.url, note: missing.join('; ') }], { wordCount: wc }));
    } else {
      results.push(R(214, 'pass', `${shortPath(p.url)}: ${wc} words with staff, testimonial, neighborhood and parking/transit signals present.`, [], { wordCount: wc }));
    }
  }
  return results;
};

// ---------------------------------------------------------------------------
// 215 — programmatic /service/city matrix similarity
// ---------------------------------------------------------------------------

checkers[215] = async (ctx) => {
  const pages = htmlPages(ctx).filter((p) => (p.doc.wordCount || 0) >= 50);
  // Group by template: path minus final segment, only groups of 5+ siblings.
  const groups = new Map();
  for (const p of pages) {
    const segs = pathOf(p.url).replace(/\/+$/, '').split('/').filter(Boolean);
    if (segs.length < 2) continue;
    const parent = '/' + segs.slice(0, -1).join('/');
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push(p);
  }
  const suspects = [...groups.entries()].filter(([, list]) => list.length >= 5);
  if (!suspects.length) {
    return R(215, 'pass', 'No programmatic URL group of 5+ sibling pages detected — no /service/city matrix pattern to test. Rule for future builds: a /services/<service>/<city>/ matrix is safe ONLY with differentiated content and real delivery per cell; a swapped-noun 200-page matrix is exactly what the March 2026 core update hit.', [], { templateGroups: 0 });
  }
  const failing = [];
  const summary = [];
  for (const [parent, list] of suspects) {
    const pairs = pairwiseSimilarity(list, 10);
    if (!pairs.length) continue;
    const avg = pairs.reduce((a, x) => a + x.sim, 0) / pairs.length;
    summary.push(`${parent}/* (${list.length} pages, avg ${Math.round(avg * 100)}%)`);
    if (avg > 0.85) failing.push({ parent, list, avg, pairs });
  }
  const metrics = { templateGroups: suspects.length, failingGroups: failing.length };
  if (failing.length) {
    const f = failing[0];
    return R(215, 'fail',
      `Programmatic page matrix with >85% cross-page similarity: ${f.parent}/* — ${f.list.length} sibling pages average ${Math.round(f.avg * 100)}% 5-gram-shingle similarity${failing.length > 1 ? ` (+${failing.length - 1} more group(s))` : ''}. This swapped-noun pattern is exactly what the March 2026 core update demoted. Either differentiate every cell with real local/service content or consolidate the matrix.`,
      failing.flatMap((g) => g.list.slice(0, 10).map((p) => ({ url: p.url, note: `${g.parent}/* group, avg ${Math.round(g.avg * 100)}% similar` }))), metrics);
  }
  return R(215, 'pass', `${suspects.length} template group(s) of 5+ sibling pages, all with average cross-page similarity ≤85%: ${summary.slice(0, 4).join('; ')}.`, [], metrics);
};

// ---------------------------------------------------------------------------
// 216 — location-page title pattern "<Service> in <City>, <ST> | <Brand>"
// ---------------------------------------------------------------------------

checkers[216] = async (ctx) => {
  const locs = locationLeafPages(ctx);
  if (!locs.length) return R(216, 'not_applicable', 'No location pages found — title-pattern rule does not bind. Pattern when built: "<Primary Service> in <City>, <ST> | <Brand>". Note: the 2026 factor study scored title-tag LENGTH at #184 (near the bottom) — optimize for click intent, not the 60-char rule.');
  const biz = bizOf(ctx);
  const results = [];
  for (const p of locs) {
    const title = p.doc.title ? collapseWs(p.doc.title.text) : '';
    const slugCity = (pathOf(p.url).split('/').filter(Boolean).pop() || '').replace(/[-_]/g, ' ').replace(/\b(md|st|state)\b.*/i, '').trim();
    const issues = [];
    if (!title) issues.push('no <title> at all');
    else {
      const hasIn = /\b(in|near|serving)\s+[A-Z؀-ۿ]/.test(title) || /\bin\s+\w/i.test(title);
      const cityRef = biz && biz.city ? String(biz.city).toLowerCase() : slugCity.toLowerCase();
      const hasCity = cityRef && title.toLowerCase().includes(cityRef.split(' ')[0]);
      const hasService = biz && biz.category ? title.toLowerCase().includes(String(biz.category).toLowerCase().split(' ')[0]) : true;
      if (!hasIn && !hasCity) issues.push(`no "<Service> in <City>" pattern and no city name (URL suggests "${slugCity}")`);
      else if (!hasCity) issues.push(`city not in title (expected "${cityRef}")`);
      if (!hasService) issues.push(`declared category "${biz.category}" absent`);
    }
    if (issues.length) {
      results.push(R(216, 'warn', `${shortPath(p.url)}: title "${title.slice(0, 60)}" — ${issues.join('; ')}. Target pattern: "<Primary Service> in <City>, <ST> | <Brand>" for click intent (title LENGTH scored #184 in 2026 — near-bottom — so ignore the 60-char rule, not the pattern).`, [{ url: p.url, note: issues.join('; ') }]));
    } else {
      results.push(R(216, 'pass', `${shortPath(p.url)}: title carries the service-in-city pattern ("${title.slice(0, 60)}").`));
    }
  }
  return results;
};

// ---------------------------------------------------------------------------
// 217 — embedded map is a place embed (your GBP listing), not a coordinate pin
// ---------------------------------------------------------------------------

checkers[217] = async (ctx) => {
  const pages = htmlPages(ctx);
  const locs = locationLeafPages(ctx);
  const candidates = locs.length ? locs : pages;
  const maps = [];
  for (const p of candidates) {
    for (const f of (p.doc && p.doc.iframes) || []) {
      const src = String(f.src || '');
      if (f.isGoogleMap || /google\.[^/]+\/maps|maps\.google/i.test(src)) maps.push({ page: p, src, loading: f.loading });
    }
  }
  if (!maps.length) {
    const scope = locs.length ? `${locs.length} location page(s)` : `${pages.length} crawled page(s)`;
    return R(217, 'warn', `No Google Maps embed found on ${scope}. Embed YOUR OWN GBP listing: search the exact business name in Maps → Share → Embed a map (the src then carries the place via pb/cid parameters), lazy-loaded. A place embed reinforces the entity; no map loses that plus the UX.`, [], { mapsFound: 0 });
  }
  const results = [];
  for (const { page, src, loading } of maps) {
    const isEmbed = /\/maps\/embed/i.test(src);
    const hasPlaceParam = /[?&](pb=|cid=|q=place_id:)/i.test(src) || /!1m/.test(src) || /place/i.test(src);
    const bareCoord = /[?&]q=-?\d{1,3}\.\d+,\s*-?\d{1,3}\.\d+/.test(src) || /\/maps\?q=-?\d/.test(src);
    const issues = [];
    if (bareCoord || (!hasPlaceParam && isEmbed === false)) issues.push('embed resolves to a bare coordinate/address pin, not your GBP place listing');
    if (!isEmbed && !bareCoord && !hasPlaceParam) issues.push('iframe is a maps URL but not an official embed (use Share → Embed a map)');
    if (loading && loading !== 'lazy') issues.push('not lazy-loaded');
    else if (!loading) issues.push('no loading="lazy" attribute');
    if (issues.length && (bareCoord || !hasPlaceParam)) {
      results.push(R(217, 'warn', `${shortPath(page.url)}: ${issues.join('; ')} (src: ${src.slice(0, 80)}…). A generic pin renders a map but carries zero entity linkage — embed the listing found by searching your exact business name in Maps so it resolves to your Place ID/CID.`, [{ url: page.url, note: issues.join('; ') }]));
    } else if (issues.length) {
      results.push(R(217, 'warn', `${shortPath(page.url)}: place embed OK but ${issues.join('; ')}.`, [{ url: page.url, note: issues.join('; ') }]));
    } else {
      results.push(R(217, 'pass', `${shortPath(page.url)}: Google Maps place embed present (place/pb parameters), lazy-loaded.`));
    }
  }
  return results;
};

// ---------------------------------------------------------------------------
// 218 — driving-directions text block on location pages
// ---------------------------------------------------------------------------

checkers[218] = async (ctx) => {
  const locs = locationLeafPages(ctx);
  if (!locs.length) return R(218, 'not_applicable', 'No location pages found — driving-directions rule does not bind. When built: text directions from 3–5 named landmarks/highways in crawlable HTML — the legitimate home for local-entity language without stuffing.');
  const DIR_RE = /(directions?|head (north|south|east|west)|take (the|exit)|exit \d+|highway|hwy \d*|route \d+|from (downtown|the airport|city center|centre)|turn (left|right)|roundabout|junction|landmark|opposite|next to|across from|km from|miles? from|minutes? (from|away)|off (of )?[A-Z])/i;
  const results = [];
  for (const p of locs) {
    const t = String(p.doc.text || '');
    const hits = (t.match(new RegExp(DIR_RE.source, 'gi')) || []).length;
    if (hits >= 2) {
      results.push(R(218, 'pass', `${shortPath(p.url)}: driving-directions language present (${hits} direction/landmark token(s)).`, [], { directionTokens: hits }));
    } else {
      results.push(R(218, 'warn', `${shortPath(p.url)}: no driving-directions text block (${hits} direction token(s)). Add text directions from 3–5 named landmarks/highways in crawlable HTML — this is where legitimate local-entity language lives without keyword stuffing, and it feeds both local relevance and AI local answers.`, [{ url: p.url, note: `${hits} direction tokens` }], { directionTokens: hits }));
    }
  }
  return results;
};

// ---------------------------------------------------------------------------
// 219 — linking architecture: home → hub → location ≤3 clicks, no orphans,
//        location pages link to service pages
// ---------------------------------------------------------------------------

checkers[219] = async (ctx) => {
  const norm = normOf(ctx);
  const pages = htmlPages(ctx);
  const locs = locationLeafPages(ctx);
  if (!locs.length) return R(219, 'not_applicable', 'No location pages found — location linking-architecture rule does not bind. Blueprint: home → locations hub → each location within ≤3 clicks; location pages link to service pages and back with city-qualified anchors; zero orphans.');
  const hub = locationHubPage(ctx);
  // Inbound link map
  const inbound = new Map();
  for (const p of pages) {
    const from = norm(p.url);
    for (const l of (p.doc && p.doc.links) || []) {
      if (!l || !l.internal || !l.href) continue;
      const to = norm(l.href);
      if (to === from) continue;
      if (!inbound.has(to)) inbound.set(to, new Set());
      inbound.get(to).add(from);
    }
  }
  const problems = [];
  let orphans = 0;
  let deep = 0;
  let noServiceLinks = 0;
  for (const p of locs) {
    const issues = [];
    const inb = inbound.get(norm(p.url));
    if (!inb || inb.size === 0) { issues.push('ORPHAN: zero internal links point to this location page'); orphans += 1; }
    if (typeof p.depth === 'number' && p.depth > 3) { issues.push(`depth ${p.depth} clicks from home (max 3 via home → hub → location)`); deep += 1; }
    const linksToServices = ((p.doc && p.doc.links) || []).some((l) => l && l.internal && /(^|\/)services?(\/|$)|\/service-/i.test(pathOf(l.href || '')));
    if (!linksToServices) { issues.push('no links to service pages'); noServiceLinks += 1; }
    if (issues.length) problems.push({ url: p.url, note: issues.join('; ') });
  }
  const hubLinkedFromHome = hub ? (inbound.get(norm(hub.url)) || new Set()).size > 0 : false;
  const metrics = { locationPages: locs.length, orphans, deeperThan3: deep, missingServiceLinks: noServiceLinks, hubPresent: Boolean(hub), hubLinked: hubLinkedFromHome };
  if (orphans > 0) {
    return R(219, 'fail', `${orphans} orphan location page(s) (zero inbound internal links)${deep ? `, ${deep} deeper than 3 clicks` : ''}${noServiceLinks ? `, ${noServiceLinks} without service-page links` : ''}${hub ? '' : '; no locations hub page found'}. Required architecture: home → locations hub → each location in ≤3 clicks, location pages linking to service pages and back with city-qualified anchors, zero orphans.`, problems, metrics);
  }
  if (problems.length || !hub) {
    return R(219, 'warn', `Location linking architecture gaps: ${!hub ? 'no /locations hub page; ' : ''}${deep} page(s) deeper than 3 clicks, ${noServiceLinks} location page(s) not linking to any service page. Target: home → hub → location ≤3 clicks, cross-links to services with city-qualified anchors.`, problems, metrics);
  }
  return R(219, 'pass', `Location architecture sound: hub ${shortPath(hub.url)} linked from the site, all ${locs.length} location page(s) reachable in ≤3 clicks, none orphaned, all linking onward to service pages.`, [], metrics);
};
