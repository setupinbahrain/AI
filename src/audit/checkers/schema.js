// src/audit/checkers/schema.js — structured data, canonicals, hreflang.
// Ids: 59-63, 67-71, 127-143, 221-232, 272-287, 289-295, 298-303, 446-449, 669-671, 675.
// Contract: ARCHITECTURE.md — checkers receive ctx = {crawl, registryEntry, options, helpers}
// and return CheckResult | CheckResult[] (page-scope). Evidence always cites observed values.

import { fetchUrl } from '../../crawler/fetcher.js';

/* ------------------------------ toolkit ---------------------------------- */

const LB_SUBTYPES = new Set([
  'AnimalShelter', 'AutomotiveBusiness', 'AutoBodyShop', 'AutoDealer', 'AutoPartsStore', 'AutoRental',
  'AutoRepair', 'AutoWash', 'GasStation', 'MotorcycleDealer', 'MotorcycleRepair', 'ChildCare',
  'Dentist', 'DryCleaningOrLaundry', 'EmergencyService', 'FireStation', 'Hospital', 'PoliceStation',
  'EmploymentAgency', 'EntertainmentBusiness', 'AmusementPark', 'ArtGallery', 'Casino', 'ComedyClub',
  'MovieTheater', 'NightClub', 'FinancialService', 'AccountingService', 'AutomatedTeller', 'BankOrCreditUnion',
  'InsuranceAgency', 'FoodEstablishment', 'Bakery', 'BarOrPub', 'Brewery', 'CafeOrCoffeeShop', 'Distillery',
  'FastFoodRestaurant', 'IceCreamShop', 'Restaurant', 'Winery', 'GovernmentOffice', 'PostOffice',
  'HealthAndBeautyBusiness', 'BeautySalon', 'DaySpa', 'HairSalon', 'HealthClub', 'NailSalon', 'TattooParlor',
  'HomeAndConstructionBusiness', 'Electrician', 'GeneralContractor', 'HVACBusiness', 'HousePainter',
  'Locksmith', 'MovingCompany', 'Plumber', 'RoofingContractor', 'InternetCafe', 'LegalService', 'Attorney',
  'Notary', 'Library', 'LodgingBusiness', 'BedAndBreakfast', 'Campground', 'Hostel', 'Hotel', 'Motel',
  'Resort', 'MedicalBusiness', 'CommunityHealth', 'Dermatology', 'DietNutrition', 'Emergency', 'Geriatric',
  'Gynecologic', 'MedicalClinic', 'Midwifery', 'Nursing', 'Obstetric', 'Oncologic', 'Optician', 'Optometric',
  'Otolaryngologic', 'Pediatric', 'Pharmacy', 'Physician', 'Physiotherapy', 'PlasticSurgery', 'Podiatric',
  'PrimaryCare', 'Psychiatric', 'PublicHealth', 'ProfessionalService', 'RadioStation', 'RealEstateAgent',
  'RecyclingCenter', 'SelfStorage', 'ShoppingCenter', 'SportsActivityLocation', 'BowlingAlley',
  'ExerciseGym', 'GolfCourse', 'PublicSwimmingPool', 'SkiResort', 'SportsClub', 'StadiumOrArena',
  'TennisComplex', 'Store', 'BikeStore', 'BookStore', 'ClothingStore', 'ComputerStore', 'ConvenienceStore',
  'DepartmentStore', 'ElectronicsStore', 'Florist', 'FurnitureStore', 'GardenStore', 'GroceryStore',
  'HardwareStore', 'HobbyShop', 'HomeGoodsStore', 'JewelryStore', 'LiquorStore', 'MensClothingStore',
  'MobilePhoneStore', 'MovieRentalStore', 'MusicStore', 'OfficeEquipmentStore', 'OutletStore', 'PawnShop',
  'PetStore', 'ShoeStore', 'SportingGoodsStore', 'TireShop', 'ToyStore', 'WholesaleStore', 'TelevisionStation',
  'TouristInformationCenter', 'TravelAgency', 'VeterinaryCare',
]);

const DEPRECATED_TYPES = new Set([
  'HowTo', 'ClaimReview', 'EstimatedSalary', 'LearningVideo', 'SpecialAnnouncement',
  'VehicleListing', 'PracticeProblem',
]);

const ISO3166 = new Set(('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' '));

/** Flatten every JSON-LD node on a page (handles @graph, arrays, nesting). */
function nodesOf(doc) {
  const out = [];
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach(walk);
    if (v['@type'] || v['@id']) out.push(v);
    for (const [k, val] of Object.entries(v)) {
      if (k === '@context') continue;
      if (val && typeof val === 'object') walk(val);
    }
  };
  for (const block of doc?.jsonLd || []) {
    if (block && block.parsed) walk(block.parsed);
  }
  return out;
}

function typesOf(node) {
  const t = node?.['@type'];
  if (!t) return [];
  return (Array.isArray(t) ? t : [t]).map(String);
}

function hasType(node, name) {
  return typesOf(node).some((t) => t.toLowerCase() === name.toLowerCase());
}

function isLocalBusinessType(t) {
  return t === 'LocalBusiness' || LB_SUBTYPES.has(t);
}

function lbNodes(doc) {
  return nodesOf(doc).filter((n) => typesOf(n).some(isLocalBusinessType));
}

function str(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && typeof v.name === 'string') return v.name;
  return String(v);
}

function digits(v) { return String(v || '').replace(/\D/g, ''); }

function isE164(v) { return /^\+\d{8,15}$/.test(String(v || '').replace(/[\s()-]/g, '')); }

function isIso8601Duration(v) { return /^PT(?=\d)(\d+H)?(\d+M)?(\d+S)?$/i.test(String(v || '')); }

const VALID_LANG = /^(?:[a-z]{2,3})(?:-(?:[A-Z]{2}|Hans|Hant))?$/;
function validHreflangCode(code) {
  const c = String(code || '');
  if (c.toLowerCase() === 'x-default') return true;
  if (c.includes('_')) return false;
  if (/^en-UK$/i.test(c)) return false;
  if (/^-/.test(c) || /^[A-Z]{2}$/.test(c)) return false; // region-only
  return VALID_LANG.test(c);
}

function isLocationPage(url) { return /\/(locations?|branches|branch|stores?)\//i.test(url); }
function isServicePage(url) { return /\/(services?|treatments?|solutions)\//i.test(url); }

function res(id, status, evidence, affected = [], metrics = null) {
  return { id, status, evidence: String(evidence).slice(0, 1500), affected: affected.slice(0, 50), metrics };
}

function pageResults(id, pages, evalFn, passMsg, opts = {}) {
  const bad = [];
  let considered = 0;
  for (const p of pages) {
    if (!p.doc) continue;
    considered++;
    const note = evalFn(p);
    if (note) bad.push({ url: p.url, note: String(note).slice(0, 200) });
  }
  if (!considered) return res(id, 'needs_data', 'No parsed HTML pages in the crawl to evaluate.');
  if (!bad.length) return res(id, 'pass', `${passMsg} (${considered} page(s) checked).`);
  const status = opts.warn ? 'warn' : 'fail';
  return res(id, status, `${bad.length}/${considered} page(s) fail: ${bad.slice(0, 3).map((b) => `${b.url}: ${b.note}`).join(' | ')}`, bad);
}

/* --------------------------- hreflang clusters ---------------------------- */

function hreflangClusters(pages) {
  // cluster key = sorted set of member URLs; built from each page's hreflang list
  const byPage = new Map(); // url -> [{lang, href}]
  for (const p of pages) {
    if (p.doc && Array.isArray(p.doc.hreflang) && p.doc.hreflang.length) byPage.set(p.url, p.doc.hreflang);
  }
  return byPage;
}

/* ------------------------------ checkers ---------------------------------- */

export const checkers = {

  /* ---- canonicals 59-63 ---- */

  59: async ({ helpers }) => pageResults(59, helpers.pages, (p) => {
    const d = p.doc;
    if (d.canonicalCount === 0 || !d.canonical) return 'no rel=canonical in <head>';
    if (d.canonicalCount > 1) return `${d.canonicalCount} canonical tags (must be exactly one)`;
    const href = d.canonical.href || '';
    if (!/^https?:\/\//i.test(href)) return `canonical is not absolute: "${href}"`;
    if (p.url.startsWith('https://') && href.startsWith('http://')) return `canonical downgrades to http: ${href}`;
    return null;
  }, 'Every page carries exactly one absolute canonical'),

  60: async ({ helpers, crawl }) => {
    const known = new Map(helpers.pages.map((p) => [helpers.norm(p.url), p]));
    const bad = [];
    let probed = 0;
    for (const p of helpers.pages) {
      const href = p.doc?.canonical?.href;
      if (!href) continue;
      const target = helpers.norm(href);
      if (target === helpers.norm(p.url)) continue; // self-canonical
      const kp = known.get(target);
      if (kp) {
        if (kp.status !== 200) bad.push({ url: p.url, note: `canonical target ${href} returns ${kp.status}` });
        else if (kp.doc?.canonical?.href && helpers.norm(kp.doc.canonical.href) !== target) {
          bad.push({ url: p.url, note: `canonical target ${href} is itself canonicalized to ${kp.doc.canonical.href}` });
        }
      } else if (probed < 30) {
        probed++;
        const r = await fetchUrl(href, { cache: true });
        if (r.status !== 200) bad.push({ url: p.url, note: `canonical target ${href} returns ${r.status || r.error}` });
        else if (r.body) {
          const m = r.body.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)
            || r.body.match(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
          if (m && helpers.norm(m[1]) !== target) bad.push({ url: p.url, note: `canonical target ${href} points on to ${m[1]} (chain)` });
        }
      }
    }
    if (!bad.length) return res(60, 'pass', `All canonical targets return 200 and are self-canonical (${probed} probed live).`);
    return res(60, 'fail', `${bad.length} canonical target problem(s): ${bad.slice(0, 3).map((b) => b.note).join(' | ')}`, bad);
  },

  61: async ({ helpers }) => pageResults(61, helpers.pages, (p) => {
    const d = p.doc;
    const noindex = d.metaRobots?.noindex || /noindex/i.test(p.headers?.['x-robots-tag'] || '');
    const cross = d.canonical?.href && helpers.norm(d.canonical.href) !== helpers.norm(p.url);
    if (noindex && cross) return `noindex combined with cross-canonical to ${d.canonical.href} — conflicting signals`;
    return null;
  }, 'No page mixes noindex with a cross-page canonical'),

  62: async ({ helpers }) => pageResults(62, helpers.pages.filter((p) => p.url.includes('?')), (p) => {
    const href = p.doc?.canonical?.href || '';
    if (!href) return 'parameterized URL with no canonical';
    if (href.includes('?')) return `canonical still carries parameters: ${href}`;
    return null;
  }, 'Parameterized URLs canonicalize to clean URLs'),

  63: async ({ helpers }) => {
    const paginated = helpers.pages.filter((p) => /(\/page\/\d+|[?&]page=\d+)/i.test(p.url));
    if (!paginated.length) return res(63, 'not_applicable', 'No paginated URL patterns (/page/N, ?page=N) found in the crawl.');
    const bad = [];
    for (const p of paginated) {
      const href = p.doc?.canonical?.href;
      if (href && helpers.norm(href) !== helpers.norm(p.url)) {
        const isPage1 = !/(\/page\/\d+|[?&]page=\d+)/i.test(href);
        bad.push({ url: p.url, note: isPage1 ? `canonicalizes to page 1 (${href}) — never do this` : `cross-canonical to ${href}` });
      }
    }
    if (!bad.length) return res(63, 'pass', `${paginated.length} paginated page(s) are self-canonical.`);
    return res(63, 'fail', `${bad.length}/${paginated.length} paginated pages canonicalize away: ${bad[0].note}`, bad);
  },

  /* ---- hreflang 67-71 (and the 274-282 strategic framings) ---- */

  67: async (ctx) => hreflangReturnLinks(ctx, 67),
  68: async (ctx) => hreflangXDefault(ctx, 68),
  69: async (ctx) => hreflangCodes(ctx, 69),
  70: async (ctx) => hreflangTargets(ctx, 70),
  71: async (ctx) => hreflangDelivery(ctx, 71),

  /* ---- schema validation 127-143 ---- */

  127: async ({ helpers }) => localSchemaValidation(helpers, 127,
    'Local validation (required properties per type). Confirm with Google’s Rich Results Test on the live URLs.'),
  128: async ({ helpers }) => localSchemaValidation(helpers, 128,
    'Local vocabulary validation. Confirm with validator.schema.org, which catches errors Google’s tool ignores.'),

  129: async ({ helpers }) => pageResults(129, helpers.pages, (p) => {
    const jsonldTypes = new Set(nodesOf(p.doc).flatMap(typesOf).map((t) => t.toLowerCase()));
    const dup = [...new Set([...(p.doc.microdataTypes || []), ...(p.doc.rdfaTypes || [])])]
      .filter((t) => jsonldTypes.has(String(t).split('/').pop().toLowerCase()));
    if (dup.length) return `microdata/RDFa duplicates JSON-LD entities: ${dup.slice(0, 3).join(', ')}`;
    return null;
  }, 'JSON-LD only — no duplicate microdata/RDFa entities'),

  130: async ({ helpers }) => {
    const rendered = helpers.pages.filter((p) => p.renderedDoc);
    if (!rendered.length) return res(130, 'needs_data', 'No rendered sample available (Chromium missing) — cannot compare raw vs rendered JSON-LD. Raw-HTML JSON-LD presence itself is checked in #232.');
    const bad = [];
    for (const p of rendered) {
      const raw = new Set(nodesOf(p.doc).flatMap(typesOf));
      const ren = nodesOf(p.renderedDoc).flatMap(typesOf).filter((t) => !raw.has(t));
      if (ren.length) bad.push({ url: p.url, note: `types only in rendered DOM (GTM-injected?): ${[...new Set(ren)].slice(0, 4).join(', ')}` });
    }
    if (!bad.length) return res(130, 'pass', `All JSON-LD present in raw server HTML on ${rendered.length} rendered sample page(s).`);
    return res(130, 'fail', `${bad.length} page(s) rely on client-side schema injection — render-dependent and fragile.`, bad);
  },

  131: async ({ helpers }) => {
    const v = localSchemaValidation(helpers, 131, '');
    return res(131, 'needs_data',
      `Requires GSC → Enhancements (every reported type must show 0 errors). Local validation found: ${v.evidence.slice(0, 400)}`);
  },

  132: async ({ helpers, options }) => {
    const targets = helpers.pages.filter((p) => p === helpers.homepage || isLocationPage(p.url));
    if (!targets.length) return res(132, 'needs_data', 'No homepage/location pages identified in the crawl.');
    const bad = [];
    for (const p of targets) {
      const lbs = lbNodes(p.doc);
      if (!lbs.length) { bad.push({ url: p.url, note: 'no LocalBusiness JSON-LD at all' }); continue; }
      const specific = lbs.some((n) => typesOf(n).some((t) => LB_SUBTYPES.has(t)));
      if (!specific) bad.push({ url: p.url, note: `bare "LocalBusiness" type — use the most specific subtype (e.g. ${guessSubtype(options?.business?.category)})` });
    }
    if (!bad.length) return res(132, 'pass', `LocalBusiness with a specific subtype present on all ${targets.length} homepage/location page(s).`);
    return res(132, 'fail', `${bad.length}/${targets.length} key page(s): ${bad[0].note}`, bad);
  },

  133: async ({ helpers }) => {
    const defs = new Map(); // @id -> count of full declarations
    let anon = 0;
    for (const p of helpers.pages) {
      for (const n of nodesOf(p.doc)) {
        if (!hasType(n, 'Organization')) continue;
        const props = Object.keys(n).filter((k) => !k.startsWith('@')).length;
        if (props < 2) continue; // a reference, not a declaration
        const id = n['@id'];
        if (!id) anon++;
        else defs.set(id, (defs.get(id) || 0) + 1);
      }
    }
    if (!defs.size && !anon) return res(133, 'needs_data', 'No Organization nodes found in any JSON-LD — add one Organization with a stable @id (https://domain/#organization) referenced site-wide.');
    if (defs.size === 1 && anon === 0) return res(133, 'pass', `One Organization @id used consistently: ${[...defs.keys()][0]} (declared on ${[...defs.values()][0]} page(s)).`);
    return res(133, 'fail', `@id graph is fragmented: ${defs.size} distinct Organization @id value(s) (${[...defs.keys()].slice(0, 3).join(', ')}) plus ${anon} declaration(s) with no @id. Use ONE stable @id and reference it via publisher/provider instead of re-declaring.`);
  },

  134: async ({ helpers }) => {
    const arts = helpers.pages.filter((p) => nodesOf(p.doc).some((n) => hasType(n, 'Article') || hasType(n, 'NewsArticle') || hasType(n, 'BlogPosting')));
    if (!arts.length) return res(134, 'not_applicable', 'No Article/NewsArticle/BlogPosting markup in the crawl.');
    return pageResults(134, arts, (p) => {
      for (const n of nodesOf(p.doc)) {
        if (!(hasType(n, 'Article') || hasType(n, 'NewsArticle') || hasType(n, 'BlogPosting'))) continue;
        const a = n.author;
        if (!a) return 'Article has no author property';
        const anode = Array.isArray(a) ? a[0] : a;
        if (typeof anode === 'string') return 'author is a bare string — nest a Person node with @id and sameAs';
        if (!hasType(anode, 'Person') && !anode['@id']) return 'author is not a Person node with @id';
        if (!anode.sameAs && !anode['@id']) return 'author Person lacks sameAs and @id';
      }
      return null;
    }, 'Article authors are Person nodes with @id/sameAs');
  },

  135: async ({ helpers }) => {
    let best = null;
    for (const p of helpers.pages) {
      for (const n of nodesOf(p.doc)) {
        if (hasType(n, 'Organization') || typesOf(n).some(isLocalBusinessType)) {
          const sa = Array.isArray(n.sameAs) ? n.sameAs : (n.sameAs ? [n.sameAs] : []);
          if (!best || sa.length > best.count) best = { count: sa.length, urls: sa, hasMaps: sa.some((u) => /google\.[a-z.]+\/maps|maps\.google|[?&]cid=/i.test(String(u))) };
        }
      }
    }
    if (!best) return res(135, 'fail', 'No Organization/LocalBusiness node carries a sameAs array — the entity has no disambiguation payload.');
    if (best.count >= 4) return res(135, best.hasMaps ? 'pass' : 'warn',
      `sameAs carries ${best.count} profile(s)${best.hasMaps ? ' including a Google Maps URL' : ' — Google Maps CID URL is missing (add it)'}.`, [], { sameAsCount: best.count });
    return res(135, 'warn', `sameAs has only ${best.count} profile(s) — cover every owned profile (GBP/Maps CID, Facebook, LinkedIn, Instagram, Yelp, directories).`, [], { sameAsCount: best.count });
  },

  136: async ({ helpers }) => {
    for (const p of helpers.pages) {
      for (const n of nodesOf(p.doc)) {
        if (!hasType(n, 'Organization')) continue;
        const missing = [];
        if (!n.logo) missing.push('logo (min 112×112 square)');
        if (!n.contactPoint) missing.push('contactPoint');
        if (!n.foundingDate) missing.push('foundingDate');
        if (!missing.length) return res(136, 'pass', 'Organization carries logo, contactPoint and foundingDate.');
        return res(136, 'warn', `Organization node is missing: ${missing.join(', ')}.`, [{ url: p.url, note: missing.join(', ') }]);
      }
    }
    return res(136, 'needs_data', 'No Organization node found — add one (see check 133) with logo, contactPoint, foundingDate.');
  },

  137: async ({ helpers }) => {
    const withBc = helpers.pages.filter((p) => nodesOf(p.doc).some((n) => hasType(n, 'BreadcrumbList')));
    if (!withBc.length) return res(137, 'warn', 'No BreadcrumbList markup found on any page (see also check 91).');
    return pageResults(137, withBc, (p) => {
      for (const n of nodesOf(p.doc)) {
        if (!hasType(n, 'BreadcrumbList')) continue;
        const items = Array.isArray(n.itemListElement) ? n.itemListElement : [];
        if (!items.length) return 'BreadcrumbList has no itemListElement';
        const positions = items.map((i) => Number(i.position)).filter(Number.isFinite).sort((a, b) => a - b);
        for (let i = 0; i < positions.length; i++) {
          if (positions[i] !== i + 1) return `positions not sequential from 1: [${positions.join(',')}]`;
        }
        if (!p.doc.breadcrumbHtml) return 'BreadcrumbList markup present but no visible HTML breadcrumb matches it';
      }
      return null;
    }, 'BreadcrumbList positions sequential from 1 and matched by visible breadcrumbs');
  },

  138: async ({ helpers }) => {
    const dep = [];
    let faqPages = 0;
    for (const p of helpers.pages) {
      const types = new Set(nodesOf(p.doc).flatMap(typesOf));
      for (const t of types) if (DEPRECATED_TYPES.has(t)) dep.push({ url: p.url, note: `deprecated type ${t}` });
      if (types.has('FAQPage')) faqPages++;
    }
    const faqNote = faqPages
      ? ` FAQPage found on ${faqPages} page(s): rich results ended May 7 2026 — keep the markup (zero cost) and keep the visible Q&A, but expect no rich result.`
      : '';
    if (!dep.length) return res(138, faqPages ? 'warn' : 'pass', `No deprecated schema types (HowTo, ClaimReview, EstimatedSalary, LearningVideo, SpecialAnnouncement, VehicleListing, PracticeProblem).${faqNote}`);
    return res(138, 'fail', `${dep.length} deprecated type occurrence(s): ${dep.slice(0, 3).map((d) => `${d.note} on ${d.url}`).join(' | ')}.${faqNote} Remove the deprecated blocks.`, dep);
  },

  139: async ({ helpers }) => {
    const prods = pagesWithType(helpers, 'Product');
    if (!prods.length) return res(139, 'not_applicable', 'No Product markup in the crawl.');
    return pageResults(139, prods, (p) => {
      for (const n of nodesOf(p.doc)) {
        if (!hasType(n, 'Product')) continue;
        const offers = Array.isArray(n.offers) ? n.offers : (n.offers ? [n.offers] : []);
        for (const o of offers) {
          const rp = o.hasMerchantReturnPolicy || n.hasMerchantReturnPolicy;
          const cc = rp && (rp.returnPolicyCountry || rp.applicableCountry);
          if (!cc) return 'Product/offer lacks returnPolicyCountry (now required)';
          const code = typeof cc === 'object' ? cc.name : cc;
          if (!ISO3166.has(String(code).toUpperCase())) return `returnPolicyCountry "${code}" is not a valid ISO 3166 alpha-2 code`;
        }
      }
      return null;
    }, 'Product returnPolicyCountry present with valid ISO 3166 codes');
  },

  140: async ({ helpers }) => pageResults(140, helpers.pages, (p) => {
    const hasRatingMarkup = nodesOf(p.doc).some((n) => hasType(n, 'AggregateRating') || hasType(n, 'Review')
      || n.aggregateRating || n.review);
    if (!hasRatingMarkup) return null;
    const text = (p.doc.text || '').toLowerCase();
    const visible = /review|rating|stars?|★/.test(text) && (p.doc.wordCount || 0) > 60;
    if (!visible) return 'AggregateRating/Review markup with no visible review content on the page — self-serving markup is a policy violation';
    return null;
  }, 'Rating markup only appears where reviews are visibly rendered'),

  141: async ({ helpers }) => {
    const arts = helpers.pages.filter((p) => nodesOf(p.doc).some((n) => hasType(n, 'Article') || hasType(n, 'NewsArticle')));
    if (!arts.length) return res(141, 'not_applicable', 'No Article/NewsArticle markup in the crawl.');
    return pageResults(141, arts, (p) => {
      for (const n of nodesOf(p.doc)) {
        if (!(hasType(n, 'Article') || hasType(n, 'NewsArticle'))) continue;
        const problems = [];
        if (n.headline && String(n.headline).length > 110) problems.push(`headline ${String(n.headline).length} chars (max 110)`);
        if (!n.datePublished) problems.push('datePublished missing');
        if (!n.dateModified) problems.push('dateModified missing');
        if (!n.author) problems.push('author missing');
        if (!n.publisher) problems.push('publisher missing');
        if (!n.image) problems.push('image missing (needs ≥1200px wide, 16:9/4:3/1:1)');
        if (problems.length) return problems.join('; ');
      }
      return null;
    }, 'Article markup complete (headline length, dates, author, publisher, image)');
  },

  142: async (ctx) => videoObjectCheck(ctx, 142),

  143: async ({ helpers }) => pageResults(143, helpers.pages, (p) => {
    const text = (p.doc.text || '').toLowerCase();
    for (const n of lbNodes(p.doc)) {
      const name = str(n.name);
      if (name && !text.includes(name.toLowerCase().slice(0, 30))) return `schema name "${name}" not findable in rendered text`;
      const tel = digits(n.telephone);
      if (tel && !digits(p.doc.text).includes(tel.slice(-7))) return `schema telephone ${n.telephone} not findable in rendered text`;
    }
    return null;
  }, 'Schema values are findable in the rendered text', { warn: true }),

  /* ---- LocalBusiness depth 221-232 ---- */

  221: async (ctx) => checkers[132]({ ...ctx, registryEntry: { ...ctx.registryEntry, id: 221 } }).then((r) => ({ ...r, id: 221 })),

  222: async ({ helpers }) => {
    const withLb = helpers.pages.filter((p) => lbNodes(p.doc).length);
    if (!withLb.length) return res(222, 'needs_data', 'No LocalBusiness nodes found to evaluate @id stability.');
    return pageResults(222, withLb, (p) => {
      for (const n of lbNodes(p.doc)) {
        const id = n['@id'];
        if (!id) return 'LocalBusiness node has no @id — give it a stable page-anchored @id (…/#localbusiness)';
        if (!/^https?:\/\//i.test(id)) return `@id "${id}" is not an absolute URL`;
      }
      return null;
    }, 'LocalBusiness nodes carry stable absolute @ids');
  },

  223: async ({ helpers }) => {
    const withLb = helpers.pages.filter((p) => lbNodes(p.doc).length);
    if (!withLb.length) return res(223, 'fail', 'No LocalBusiness JSON-LD anywhere in the crawl — required: name, full PostalAddress, telephone (E.164), url, image.');
    return pageResults(223, withLb, (p) => {
      for (const n of lbNodes(p.doc)) {
        const missing = [];
        if (!n.name) missing.push('name');
        const a = n.address || {};
        for (const f of ['streetAddress', 'addressLocality', 'addressRegion', 'postalCode', 'addressCountry']) {
          if (!a[f]) missing.push(`address.${f}`);
        }
        if (!n.telephone) missing.push('telephone');
        else if (!isE164(n.telephone)) missing.push(`telephone not E.164 ("${n.telephone}")`);
        if (!n.url) missing.push('url');
        if (!n.image) missing.push('image');
        if (missing.length) return `missing/invalid: ${missing.join(', ')}`;
      }
      return null;
    }, 'LocalBusiness nodes carry all required properties with E.164 phones');
  },

  224: async ({ helpers }) => {
    const geos = [];
    for (const p of helpers.pages) {
      for (const n of lbNodes(p.doc)) {
        if (n.geo) geos.push({ url: p.url, geo: n.geo });
      }
    }
    if (!geos.length) return res(224, 'fail', 'No GeoCoordinates on any LocalBusiness node — add geo with 6-decimal latitude/longitude taken from your actual map pin.');
    const bad = [];
    for (const g of geos) {
      const lat = String(g.geo.latitude ?? ''); const lng = String(g.geo.longitude ?? '');
      const dec = (s) => (s.split('.')[1] || '').length;
      if (!lat || !lng) bad.push({ url: g.url, note: 'geo missing latitude/longitude' });
      else if (dec(lat) < 6 || dec(lng) < 6) bad.push({ url: g.url, note: `only ${dec(lat)}/${dec(lng)} decimal places (${lat}, ${lng}) — 6 required; a 2-decimal value is a ~1km box, not a pin` });
    }
    if (!bad.length) return res(224, 'pass', `GeoCoordinates carry ≥6 decimals on ${geos.length} node(s). Paste them into Maps and confirm they land on the customer entrance.`);
    return res(224, 'fail', `${bad.length}/${geos.length} geo value(s) too coarse: ${bad[0].note}`, bad);
  },

  225: async ({ helpers }) => {
    const withLb = helpers.pages.filter((p) => lbNodes(p.doc).length);
    if (!withLb.length) return res(225, 'needs_data', 'No LocalBusiness nodes found.');
    return pageResults(225, withLb, (p) => {
      for (const n of lbNodes(p.doc)) {
        const oh = n.openingHoursSpecification;
        if (!oh) return 'no openingHoursSpecification — given open-at-time-of-search is local factor #5 (189), hours consistency across GBP + schema + site is a real signal';
        const arr = Array.isArray(oh) ? oh : [oh];
        for (const spec of arr) {
          if (!spec.dayOfWeek) return 'openingHoursSpecification entry missing dayOfWeek';
          for (const f of ['opens', 'closes']) {
            if (!spec[f]) return `openingHoursSpecification entry missing ${f}`;
            if (!/^\d{2}:\d{2}(:\d{2})?$/.test(String(spec[f]))) return `${f}="${spec[f]}" is not 24h HH:MM`;
          }
        }
      }
      return null;
    }, 'openingHoursSpecification complete with 24h HH:MM times', { warn: true });
  },

  226: async ({ helpers }) => lbProp(helpers, 226, (n) => {
    const m = str(n.hasMap);
    if (!m) return 'no hasMap — point it at the Maps place URL (?cid= or full place URL)';
    if (!/google\.[a-z.]+\/maps|maps\.google|maps\.app\.goo|[?&]cid=/i.test(m)) return `hasMap "${m.slice(0, 60)}" is not a Google Maps place URL`;
    return null;
  }, 'hasMap points at the Google Maps place URL', true),

  227: async ({ helpers }) => lbProp(helpers, 227, (n) => {
    const sa = Array.isArray(n.sameAs) ? n.sameAs : (n.sameAs ? [n.sameAs] : []);
    if (sa.length < 3) return `sameAs has ${sa.length} entries — target the GBP place URL, Facebook, LinkedIn, Yelp, Apple Business, Instagram, directories, Wikidata`;
    return null;
  }, 'LocalBusiness sameAs covers ≥3 profiles', true),

  228: async ({ helpers }) => lbProp(helpers, 228, (n) => {
    const as = n.areaServed;
    if (!as) return 'no areaServed — mirror exactly the ≤20 GBP service areas';
    const count = Array.isArray(as) ? as.length : 1;
    if (count > 20) return `areaServed lists ${count} areas — GBP caps at 20; the sets must be identical`;
    return null;
  }, 'areaServed present with ≤20 areas', true),

  229: async ({ helpers }) => lbProp(helpers, 229, (n) => (n.priceRange ? null : 'priceRange not set (informational)'), 'priceRange present', true),

  230: async ({ helpers }) => {
    const all = [];
    for (const p of helpers.pages) for (const n of lbNodes(p.doc)) all.push({ url: p.url, n });
    const distinct = new Set(all.map((x) => x.n['@id'] || str(x.n.name)));
    if (distinct.size < 2) return res(230, 'not_applicable', `Single LocalBusiness entity (${distinct.size}) — multi-location linkage not needed.`);
    const linked = all.some((x) => x.n.parentOrganization || x.n.branchOf) ||
      helpers.pages.some((p) => nodesOf(p.doc).some((n) => hasType(n, 'Organization') && n.subOrganization));
    if (linked) return res(230, 'pass', `${distinct.size} LocalBusiness entities linked via parentOrganization/subOrganization/branchOf.`);
    return res(230, 'fail', `${distinct.size} distinct LocalBusiness entities with NO parentOrganization/subOrganization/branchOf linkage — multi-location entity graphs resolve badly without it.`);
  },

  231: async ({ helpers }) => {
    const svc = helpers.pages.filter((p) => isServicePage(p.url));
    if (!svc.length) return res(231, 'not_applicable', 'No /services/ pages in the crawl.');
    return pageResults(231, svc, (p) => {
      const s = nodesOf(p.doc).find((n) => hasType(n, 'Service'));
      if (!s) return 'no Service schema on this service page';
      if (!s.provider) return 'Service schema lacks provider referencing the LocalBusiness @id';
      return null;
    }, 'Service pages carry Service schema with provider', { warn: true });
  },

  232: async ({ helpers }) => {
    const targets = helpers.pages.filter((p) => p === helpers.homepage || isLocationPage(p.url));
    const bad = targets.filter((p) => !lbNodes(p.doc).length && p.renderedDoc && lbNodes(p.renderedDoc).length)
      .map((p) => ({ url: p.url, note: 'LocalBusiness only in rendered DOM — deploy server-side, view-source: must contain it' }));
    const missing = targets.filter((p) => !lbNodes(p.doc).length && (!p.renderedDoc || !lbNodes(p.renderedDoc).length));
    if (bad.length) return res(232, 'fail', `${bad.length} page(s) inject LocalBusiness client-side (GTM) — fragile and render-dependent.`, bad);
    if (missing.length === targets.length) return res(232, 'fail', 'No LocalBusiness JSON-LD in the raw HTML of homepage/location pages (see check 132).', missing.map((p) => ({ url: p.url, note: 'absent' })));
    return res(232, 'pass', `LocalBusiness JSON-LD present in raw server HTML on ${targets.length - missing.length}/${targets.length} key page(s).`);
  },

  /* ---- international 272-282, 289 ---- */

  272: async ({ helpers }) => {
    const structure = detectIntlStructure(helpers);
    return res(272, 'needs_data', `Strategy decision. Detected structure: ${structure}. Subfolder (example.com/de/) is the default answer — ccTLD is the only remaining structural geo signal since GSC country targeting was removed, but it forfeits authority consolidation.`);
  },
  273: async () => res(273, 'needs_data', 'Process check: delete any internal doc referencing "set country targeting in Search Console" — that report is deprecated and removed. hreflang is the only geo lever now.'),
  274: async (ctx) => hreflangDelivery(ctx, 274),
  275: async (ctx) => hreflangReturnLinks(ctx, 275),
  276: async ({ helpers }) => {
    const byPage = hreflangClusters(helpers.pages);
    if (!byPage.size) return res(276, 'not_applicable', 'No hreflang annotations found in the crawl.');
    const bad = [];
    for (const [url, list] of byPage) {
      const self = list.some((h) => helpers.norm(h.href) === helpers.norm(url));
      if (!self) bad.push({ url, note: 'page does not include a self-referencing hreflang entry' });
    }
    if (!bad.length) return res(276, 'pass', `All ${byPage.size} annotated page(s) self-reference.`);
    return res(276, 'fail', `${bad.length}/${byPage.size} annotated page(s) lack a self-referencing hreflang.`, bad);
  },
  277: async (ctx) => hreflangXDefault(ctx, 277),
  278: async (ctx) => hreflangCodes(ctx, 278),
  279: async (ctx) => hreflangTargets(ctx, 279),
  280: async ({ helpers }) => {
    const byPage = hreflangClusters(helpers.pages);
    if (!byPage.size) return res(280, 'not_applicable', 'No hreflang annotations found.');
    const bad = [];
    for (const [url, list] of byPage) {
      const p = helpers.pages.find((x) => x.url === url);
      const can = p?.doc?.canonical?.href;
      if (!can) continue;
      const canN = helpers.norm(can);
      if (canN !== helpers.norm(url) && list.some((h) => helpers.norm(h.href) === canN)) {
        bad.push({ url, note: `canonical points at alternate-language URL ${can} — every cluster member must stay self-canonical` });
      }
    }
    if (!bad.length) return res(280, 'pass', 'No page canonicalizes to another language version.');
    return res(280, 'fail', `${bad.length} page(s) canonicalize across the hreflang cluster — this voids the cluster.`, bad);
  },
  281: async ({ helpers }) => {
    const byPage = hreflangClusters(helpers.pages);
    const bad = [];
    for (const p of helpers.pages) {
      const lang = (p.doc?.lang || '').toLowerCase();
      const own = (byPage.get(p.url) || []).find((h) => helpers.norm(h.href) === helpers.norm(p.url));
      if (own && lang && own.lang.toLowerCase().split('-')[0] !== lang.split('-')[0]) {
        bad.push({ url: p.url, note: `html lang="${p.doc.lang}" vs hreflang "${own.lang}"` });
      }
      if (/^(ar|he)\b/.test(lang) && p.doc?.dir !== 'rtl') bad.push({ url: p.url, note: `lang=${lang} but dir="rtl" is missing` });
    }
    if (!bad.length) return res(281, 'pass', 'html lang matches hreflang; RTL direction set where required.');
    return res(281, 'fail', `${bad.length} lang/dir mismatch(es): ${bad[0].note}`, bad);
  },
  282: async ({ crawl }) => {
    const localeRedirect = (crawl.variants || []).some((v) => (v.redirectChain || []).some((r) => /\/(en|de|fr|es|ar|it|pt|zh|ja)(-[a-z]{2})?\//i.test(r.location || '')));
    if (localeRedirect) return res(282, 'warn', 'Host variants redirect into locale paths — if this is IP-based, Googlebot (crawling from US IPs) never sees non-US versions. Serve the requested URL and suggest the local version with a dismissible banner instead.');
    return res(282, 'pass', 'No IP-based locale auto-redirect pattern observed on host variants (verify from another geography to be sure).');
  },
  289: async ({ helpers }) => {
    const byPage = hreflangClusters(helpers.pages);
    if (!byPage.size) return res(289, 'not_applicable', 'No hreflang clusters found.');
    const bad = [];
    for (const [url, list] of byPage) {
      const p = helpers.pages.find((x) => x.url === url);
      const can = p?.doc?.canonical?.href;
      if (!can || helpers.norm(can) === helpers.norm(url)) continue;
      const sameLang = list.filter((h) => h.lang.toLowerCase().startsWith('en')).length >= 2;
      if (sameLang && list.some((h) => helpers.norm(h.href) === helpers.norm(can))) {
        bad.push({ url, note: `regional variant canonicalizes to ${can} — hreflang handles regional variants; each stays self-canonical` });
      }
    }
    if (!bad.length) return res(289, 'pass', 'Regional-language variants stay self-canonical.');
    return res(289, 'fail', `${bad.length} regional variant(s) canonicalized away.`, bad);
  },

  283: async () => res(283, 'needs_data', 'Per-market localization review: local currency symbol and code, date format, number separators, phone/address format, units, payment logos — needs a native reviewer per market.'),
  284: async () => res(284, 'needs_data', 'Native-speaker review of each market’s top 50 pages by traffic. Red flags: literal idiom translation, untranslated UI strings, wrong formality register (tu/usted, du/Sie).'),
  285: async () => res(285, 'needs_data', 'Per-market keyword research in Ahrefs/Semrush with native seed terms in the target market database — the translated term is frequently not the searched term (Handy vs mobile phone; móvil vs celular).'),
  286: async () => res(286, 'needs_data', 'Per-market SERP verification with the correct country database AND device — layout and competitor set differ by country.'),
  287: async () => res(287, 'needs_data', 'Separate GSC properties per market; check Performance → Countries per property to verify each version surfaces where intended.'),

  /* ---- e-commerce schema 290-295, 298-303 ---- */

  290: async ({ helpers }) => {
    const prods = pagesWithType(helpers, 'Product');
    if (!prods.length) return res(290, 'not_applicable', 'No Product markup in the crawl.');
    return pageResults(290, prods, (p) => {
      for (const n of nodesOf(p.doc)) {
        if (!hasType(n, 'Product')) continue;
        const missing = [];
        if (!n.name) missing.push('name');
        if (!n.image) missing.push('image');
        else {
          const imgs = Array.isArray(n.image) ? n.image : [n.image];
          if (imgs.some((i) => !/^https?:\/\//i.test(str(i.url || i)))) missing.push('image URLs must be absolute');
        }
        if (!n.description) missing.push('description');
        if (!n.sku) missing.push('sku');
        const o = Array.isArray(n.offers) ? n.offers[0] : n.offers;
        if (!o) missing.push('offers');
        else {
          for (const f of ['price', 'priceCurrency', 'availability', 'url']) if (!o[f]) missing.push(`offers.${f}`);
        }
        if (!n.gtin && !n.gtin13 && !n.gtin12 && !n.mpn) missing.push('gtin/mpn (Google matches products on GTIN)');
        if (!n.brand) missing.push('brand');
        if (missing.length) return `missing: ${missing.join(', ')}`;
      }
      return null;
    }, 'Product markup complete with identifiers');
  },

  291: async ({ helpers }) => {
    const prods = pagesWithType(helpers, 'Product');
    if (!prods.length) return res(291, 'not_applicable', 'No Product markup.');
    return pageResults(291, prods, (p) => {
      for (const n of nodesOf(p.doc)) {
        if (!hasType(n, 'Product')) continue;
        const offers = Array.isArray(n.offers) ? n.offers : (n.offers ? [n.offers] : []);
        for (const o of offers) {
          if (o.availability && !/^https?:\/\/schema\.org\//i.test(String(o.availability))) {
            return `availability "${o.availability}" must be a schema.org URL (https://schema.org/InStock)`;
          }
        }
      }
      return null;
    }, 'availability uses schema.org URL values');
  },

  292: async ({ helpers }) => {
    const prods = pagesWithType(helpers, 'Product');
    if (!prods.length) return res(292, 'not_applicable', 'No Product markup.');
    const now = new Date();
    return pageResults(292, prods, (p) => {
      for (const n of nodesOf(p.doc)) {
        if (!hasType(n, 'Product')) continue;
        const offers = Array.isArray(n.offers) ? n.offers : (n.offers ? [n.offers] : []);
        for (const o of offers) {
          if (!o.priceValidUntil) return 'priceValidUntil not set — its absence/expiry silently kills the rich result';
          const d = new Date(o.priceValidUntil);
          if (!Number.isNaN(d.getTime()) && d < now) return `priceValidUntil ${o.priceValidUntil} is in the past — expired`;
        }
      }
      return null;
    }, 'priceValidUntil set and in the future', { warn: true });
  },

  293: async () => res(293, 'needs_data', 'Merchant Center feed attributes (2026 spec live Apr 14 2026): handling_cutoff_time, minimum_order_value, video_link (serving from Jun 30 2026), loyalty_program_label/loyalty_tier_label — verify in Merchant Center, not on-page.'),
  294: async () => res(294, 'needs_data', 'Merchant Center image minimum rises to 500×500px for image_link/additional_image_link (warnings since Apr 14 2026, enforcement Jan 31 2027). Audit the full catalog in Merchant Center now — non-compliant products get disabled.'),
  295: async () => res(295, 'needs_data', 'Feed ↔ site schema parity (price, availability, title, image) needs the Merchant Center feed for an automated daily diff.'),

  298: async ({ helpers }) => {
    const hasGroup = helpers.pages.some((p) => nodesOf(p.doc).some((n) => hasType(n, 'ProductGroup')));
    const variantUrls = helpers.pages.filter((p) => /[?&](variant|color|size|sku)=/i.test(p.url));
    if (hasGroup && variantUrls.length) {
      return res(298, 'fail', `Mixed variant patterns: ProductGroup markup AND ${variantUrls.length} parameterized variant URL(s) — pick one pattern; half-canonicalized sets cannibalize.`, variantUrls.map((p) => ({ url: p.url, note: 'parameterized variant URL' })));
    }
    if (!hasGroup && !variantUrls.length) return res(298, 'not_applicable', 'No product-variant patterns detected.');
    return res(298, 'pass', hasGroup ? 'Single-page ProductGroup pattern in use.' : `Separate variant URLs in use (${variantUrls.length}) — ensure each has genuine independent demand and stays self-canonical.`);
  },

  299: async ({ helpers }) => {
    const oosBroken = [];
    for (const p of helpers.pages) {
      for (const n of nodesOf(p.doc)) {
        const offers = Array.isArray(n.offers) ? n.offers : (n.offers ? [n.offers] : []);
        if (offers.some((o) => /OutOfStock|Discontinued/i.test(String(o.availability || '')))) {
          if (p.status !== 200 || (p.redirectChain || []).length) oosBroken.push({ url: p.url, note: `OOS product returns ${p.status} with ${p.redirectChain?.length || 0} redirect(s) — keep OOS pages live at 200` });
        }
      }
    }
    if (!oosBroken.length) return res(299, 'pass', 'No out-of-stock pages 404ing or redirecting (temporarily OOS pages must stay live at 200 with restock info and alternatives).');
    return res(299, 'fail', `${oosBroken.length} OOS page(s) not kept live.`, oosBroken);
  },

  301: async ({ helpers }) => {
    const withAgg = helpers.pages.filter((p) => nodesOf(p.doc).some((n) => n.aggregateRating));
    if (!withAgg.length) return res(301, 'not_applicable', 'No aggregateRating markup found.');
    return pageResults(301, withAgg, (p) => {
      for (const n of nodesOf(p.doc)) {
        const ar = n.aggregateRating;
        if (!ar) continue;
        const count = Number(ar.reviewCount || ar.ratingCount || 0);
        const visible = ((p.doc.text || '').match(/review/gi) || []).length;
        if (count > 0 && visible === 0) return `aggregateRating claims ${count} reviews but no review content is visible on the page`;
      }
      return null;
    }, 'aggregateRating counts consistent with visible reviews', { warn: true });
  },

  302: async ({ helpers }) => pageResults(302, helpers.pages, (p) => {
    const widget = (p.doc.scripts || []).some((s) => /yotpo|trustpilot|bazaarvoice|okendo/i.test(s.src || ''));
    if (widget && !/review/i.test(p.doc.text || '')) return 'review widget script present but zero review text in crawlable HTML (JS-only/shadow DOM) — reviews are invisible to crawlers';
    return null;
  }, 'Review widgets render crawlable HTML', { warn: true }),

  303: async ({ helpers }) => {
    const cats = helpers.pages.filter((p) => {
      const productLinks = (p.doc?.links || []).filter((l) => l.internal && /\/(product|item|p)\//i.test(l.href)).length;
      return productLinks >= 6;
    });
    if (!cats.length) return res(303, 'not_applicable', 'No category-like pages (≥6 product links) detected.');
    return pageResults(303, cats, (p) => {
      const problems = [];
      if ((p.doc.wordCount || 0) < 80) problems.push('no unique intro copy');
      if (!nodesOf(p.doc).some((n) => hasType(n, 'CollectionPage') || hasType(n, 'ItemList'))) problems.push('no CollectionPage/ItemList schema');
      return problems.length ? problems.join('; ') : null;
    }, 'Category pages carry intro copy and CollectionPage/ItemList schema', { warn: true });
  },

  /* ---- video 446-449 ---- */

  446: async (ctx) => videoObjectCheck(ctx, 446),
  447: async ({ helpers }) => {
    const vids = pagesWithType(helpers, 'VideoObject');
    if (!vids.length) return res(447, 'not_applicable', 'No VideoObject markup.');
    return pageResults(447, vids, (p) => {
      for (const n of nodesOf(p.doc)) {
        if (!hasType(n, 'VideoObject')) continue;
        const t = str(Array.isArray(n.thumbnailUrl) ? n.thumbnailUrl[0] : n.thumbnailUrl);
        if (!t) return 'thumbnailUrl missing';
        if (!/^https?:\/\//i.test(t)) return `thumbnailUrl not absolute: ${t}`;
        if (/[?&](v|ver|hash|t)=[0-9a-f]{6,}/i.test(t)) return `thumbnailUrl looks unstable (cache-busting params): ${t.slice(0, 80)}`;
      }
      return null;
    }, 'Video thumbnails absolute and stable', { warn: true });
  },
  448: async ({ helpers }) => {
    const vids = pagesWithType(helpers, 'VideoObject');
    if (!vids.length) return res(448, 'not_applicable', 'No VideoObject markup.');
    const withClips = vids.filter((p) => nodesOf(p.doc).some((n) => hasType(n, 'Clip') || hasType(n, 'SeekToAction') || n.hasPart));
    return res(448, withClips.length ? 'pass' : 'warn',
      withClips.length
        ? `Key-moment markup (Clip/SeekToAction) present on ${withClips.length}/${vids.length} video page(s).`
        : `No Clip/SeekToAction markup on ${vids.length} video page(s) — add Clip (explicit start/end + labels, all languages) for key moments; SeekToAction only covers 12 languages.`);
  },
  449: async ({ helpers, crawl }) => {
    const vids = pagesWithType(helpers, 'VideoObject');
    if (!vids.length) return res(449, 'not_applicable', 'No VideoObject markup — video sitemap not required.');
    const hasVideoSitemap = (crawl.sitemaps || []).some((s) => /video/i.test(s.url) || /video:/i.test(JSON.stringify(s.errors || '')));
    return res(449, hasVideoSitemap ? 'pass' : 'warn',
      hasVideoSitemap ? 'A video sitemap is present.' : `${vids.length} page(s) carry video but no video sitemap was found — add one with video:player_loc/content_loc and track indexing coverage, not submission count.`);
  },

  /* ---- entity 669-671, 675 ---- */

  669: async (ctx) => checkers[133](ctx).then((r) => ({ ...r, id: 669 })),

  670: async ({ helpers }) => {
    const sameAs = new Set();
    for (const p of helpers.pages) {
      for (const n of nodesOf(p.doc)) {
        const sa = Array.isArray(n.sameAs) ? n.sameAs : (n.sameAs ? [n.sameAs] : []);
        sa.forEach((u) => typeof u === 'string' && sameAs.add(u));
      }
    }
    if (!sameAs.size) return res(670, 'fail', 'No sameAs URLs anywhere — the entity-disambiguation payload is empty (see checks 135/227).');
    const urls = [...sameAs].slice(0, 15);
    const dead = [];
    for (const u of urls) {
      const r = await fetchUrl(u, { cache: true, timeoutMs: 10000 });
      if (!r.status || r.status >= 400) dead.push({ url: u, note: `returns ${r.status || r.error}` });
    }
    const hasWikidata = [...sameAs].some((u) => /wikidata\.org/i.test(u));
    const note = hasWikidata ? 'Wikidata URI present.' : 'No Wikidata URI in sameAs — add it once the item exists (check 660).';
    if (!dead.length) return res(670, 'pass', `${urls.length}/${sameAs.size} sameAs URLs probed, all live. ${note}`);
    return res(670, 'fail', `${dead.length}/${urls.length} sameAs URL(s) dead: ${dead[0].url} ${dead[0].note}. ${note}`, dead);
  },

  671: async ({ helpers, options }) => {
    const biz = options?.business;
    if (!biz || !(biz.name || biz.phone || biz.address)) {
      return res(671, 'needs_data', 'Provide the business GBP name/phone/address (Audit form or Settings) to byte-compare LocalBusiness schema NAP against GBP.');
    }
    const bad = [];
    let found = 0;
    for (const p of helpers.pages) {
      for (const n of lbNodes(p.doc)) {
        found++;
        if (biz.name && str(n.name) !== biz.name) bad.push({ url: p.url, note: `schema name "${str(n.name)}" ≠ GBP "${biz.name}"` });
        if (biz.phone && digits(n.telephone) !== digits(biz.phone)) bad.push({ url: p.url, note: `schema phone ${n.telephone || '(none)'} ≠ GBP ${biz.phone}` });
        if (biz.address) {
          const a = n.address || {};
          const schemaAddr = [a.streetAddress, a.addressLocality].filter(Boolean).join(', ');
          if (schemaAddr && !biz.address.toLowerCase().includes(String(a.streetAddress || '').toLowerCase().slice(0, 12))) {
            bad.push({ url: p.url, note: `schema address "${schemaAddr}" differs from GBP "${biz.address}"` });
          }
        }
      }
    }
    if (!found) return res(671, 'fail', 'No LocalBusiness nodes to compare — see check 223.');
    if (!bad.length) return res(671, 'pass', `LocalBusiness NAP byte-matches the declared GBP values across ${found} node(s).`);
    return res(671, 'fail', `${bad.length} NAP variance(s) vs GBP — any variance is an entity-splitting risk: ${bad[0].note}`, bad);
  },

  675: async ({ helpers }) => {
    const about = helpers.pages.filter((p) => /\/(about|team|people|staff|author)s?\//i.test(p.url) || /\/(about|team)\.html?$/i.test(p.url));
    if (!about.length) return res(675, 'warn', 'No /about/ or /team/ pages found — create an /about/[name] page per named expert with Person schema (@id, jobTitle, worksFor, sameAs), photo, credentials.');
    const withPerson = about.filter((p) => nodesOf(p.doc).some((n) => hasType(n, 'Person')));
    if (!withPerson.length) return res(675, 'fail', `${about.length} about/team page(s) but none carries Person schema — add Person nodes with @id, jobTitle, worksFor (referencing the Organization @id), sameAs.`, about.map((p) => ({ url: p.url, note: 'no Person schema' })));
    const bad = [];
    for (const p of withPerson) {
      for (const n of nodesOf(p.doc)) {
        if (!hasType(n, 'Person')) continue;
        const missing = ['jobTitle', 'worksFor', 'sameAs'].filter((f) => !n[f]);
        if (missing.length) bad.push({ url: p.url, note: `Person "${str(n.name)}" missing ${missing.join(', ')}` });
      }
    }
    if (!bad.length) return res(675, 'pass', `Person schema complete on ${withPerson.length} about/team page(s).`);
    return res(675, 'warn', `Person schema present but incomplete: ${bad[0].note}`, bad);
  },
};

/* --------------------------- shared sub-checkers -------------------------- */

function pagesWithType(helpers, type) {
  return helpers.pages.filter((p) => nodesOf(p.doc).some((n) => hasType(n, type)));
}

function lbProp(helpers, id, evalNode, passMsg, warnOnly) {
  const withLb = helpers.pages.filter((p) => lbNodes(p.doc).length);
  if (!withLb.length) return res(id, 'needs_data', 'No LocalBusiness nodes found (see check 223).');
  const bad = [];
  for (const p of withLb) {
    for (const n of lbNodes(p.doc)) {
      const note = evalNode(n);
      if (note) { bad.push({ url: p.url, note }); break; }
    }
  }
  if (!bad.length) return res(id, 'pass', `${passMsg} on ${withLb.length} page(s).`);
  return res(id, warnOnly ? 'warn' : 'fail', `${bad.length}/${withLb.length} page(s): ${bad[0].note}`, bad);
}

function guessSubtype(category) {
  const map = { plumber: 'Plumber', plumbing: 'Plumber', dentist: 'Dentist', dental: 'Dentist', lawyer: 'Attorney', attorney: 'Attorney', legal: 'LegalService', hvac: 'HVACBusiness', electrician: 'Electrician', restaurant: 'Restaurant', roofing: 'RoofingContractor', locksmith: 'Locksmith', 'real estate': 'RealEstateAgent', clinic: 'MedicalClinic', salon: 'BeautySalon' };
  const c = String(category || '').toLowerCase();
  for (const [k, v] of Object.entries(map)) if (c.includes(k)) return v;
  return 'Plumber/Dentist/Attorney…';
}

function localSchemaValidation(helpers, id, suffix) {
  const bad = [];
  let blocks = 0;
  for (const p of helpers.pages) {
    for (const b of p.doc?.jsonLd || []) {
      blocks++;
      if (b.error) { bad.push({ url: p.url, note: `JSON parse error: ${String(b.error).slice(0, 80)}` }); continue; }
    }
    for (const n of nodesOf(p.doc)) {
      const t = typesOf(n)[0];
      const missing = [];
      if (t === 'Article' || t === 'NewsArticle' || t === 'BlogPosting') {
        for (const f of ['headline', 'datePublished', 'author', 'publisher', 'image']) if (!n[f]) missing.push(f);
      } else if (t === 'Product') {
        for (const f of ['name', 'image', 'description']) if (!n[f]) missing.push(f);
        const o = Array.isArray(n.offers) ? n.offers[0] : n.offers;
        if (!o) missing.push('offers');
        else for (const f of ['price', 'priceCurrency', 'availability']) if (!o[f]) missing.push(`offers.${f}`);
      } else if (t && isLocalBusinessType(t)) {
        for (const f of ['name', 'address', 'telephone']) if (!n[f]) missing.push(f);
      } else if (t === 'BreadcrumbList') {
        if (!Array.isArray(n.itemListElement) || !n.itemListElement.length) missing.push('itemListElement');
      } else if (t === 'VideoObject') {
        for (const f of ['name', 'description', 'thumbnailUrl', 'uploadDate']) if (!n[f]) missing.push(f);
      }
      if (missing.length) bad.push({ url: p.url, note: `${t}: missing ${missing.join(', ')}` });
    }
  }
  if (!blocks) return res(id, 'fail', `No JSON-LD blocks found anywhere on the site. ${suffix}`);
  if (!bad.length) return res(id, 'pass', `${blocks} JSON-LD block(s) parse cleanly with required properties present. ${suffix}`);
  return res(id, 'fail', `${bad.length} structured-data error(s) across ${blocks} block(s): ${bad.slice(0, 3).map((b) => b.note).join(' | ')}. ${suffix}`, bad);
}

function videoObjectCheck({ helpers }, id) {
  const vids = pagesWithType(helpers, 'VideoObject');
  if (!vids.length) return res(id, 'not_applicable', 'No VideoObject markup in the crawl.');
  return pageResults(id, vids, (p) => {
    for (const n of nodesOf(p.doc)) {
      if (!hasType(n, 'VideoObject')) continue;
      const missing = [];
      for (const f of ['name', 'description', 'thumbnailUrl', 'uploadDate']) if (!n[f]) missing.push(f);
      if (!n.contentUrl && !n.embedUrl) missing.push('contentUrl or embedUrl');
      if (n.duration && !isIso8601Duration(n.duration)) missing.push(`duration "${n.duration}" not ISO 8601 (PT#M#S)`);
      if (!n.duration) missing.push('duration');
      if (missing.length) return `VideoObject missing/invalid: ${missing.join(', ')}`;
    }
    return null;
  }, 'VideoObject markup complete');
}

function hreflangReturnLinks({ helpers }, id) {
  const byPage = hreflangClusters(helpers.pages);
  if (!byPage.size) return res(id, 'not_applicable', 'No hreflang annotations found in the crawl.');
  const bad = [];
  for (const [url, list] of byPage) {
    for (const h of list) {
      const targetN = helpers.norm(h.href);
      if (targetN === helpers.norm(url)) continue;
      const targetList = byPage.get([...byPage.keys()].find((u) => helpers.norm(u) === targetN));
      if (targetList && !targetList.some((t) => helpers.norm(t.href) === helpers.norm(url))) {
        bad.push({ url, note: `${h.href} does not link back (missing return tag) — the #1 hreflang failure mode` });
      }
    }
  }
  if (!bad.length) return res(id, 'pass', `Return links verified across ${byPage.size} annotated page(s) (targets outside the crawl not verifiable).`);
  return res(id, 'fail', `${bad.length} missing return link(s) — clusters without bidirectional tags are ignored.`, bad);
}

function hreflangXDefault({ helpers }, id) {
  const byPage = hreflangClusters(helpers.pages);
  if (!byPage.size) return res(id, 'not_applicable', 'No hreflang annotations found.');
  const bad = [];
  for (const [url, list] of byPage) {
    const xd = list.filter((h) => h.lang.toLowerCase() === 'x-default').length;
    if (xd !== 1) bad.push({ url, note: `${xd} x-default entries (must be exactly 1)` });
  }
  if (!bad.length) return res(id, 'pass', `Exactly one x-default on all ${byPage.size} annotated page(s).`);
  return res(id, 'fail', `${bad.length} page(s) with wrong x-default count.`, bad);
}

function hreflangCodes({ helpers }, id) {
  const byPage = hreflangClusters(helpers.pages);
  if (!byPage.size) return res(id, 'not_applicable', 'No hreflang annotations found.');
  const bad = [];
  for (const [url, list] of byPage) {
    for (const h of list) {
      if (!validHreflangCode(h.lang)) bad.push({ url, note: `invalid code "${h.lang}"${/en-uk/i.test(h.lang) ? ' — the country code is GB, not UK' : ''}` });
    }
  }
  if (!bad.length) return res(id, 'pass', 'All hreflang codes are valid ISO 639-1 (+ optional ISO 3166-1 alpha-2 / script).');
  return res(id, 'fail', `${bad.length} invalid hreflang code(s): ${bad[0].note}`, bad);
}

function hreflangTargets({ helpers }, id) {
  const byPage = hreflangClusters(helpers.pages);
  if (!byPage.size) return res(id, 'not_applicable', 'No hreflang annotations found.');
  const known = new Map(helpers.pages.map((p) => [helpers.norm(p.url), p]));
  const bad = [];
  for (const [url, list] of byPage) {
    for (const h of list) {
      if (!/^https?:\/\//i.test(h.href)) { bad.push({ url, note: `hreflang URL not absolute: "${h.href}"` }); continue; }
      const t = known.get(helpers.norm(h.href));
      if (!t) continue; // outside the crawl — not verifiable cheaply
      if (t.status !== 200) bad.push({ url, note: `target ${h.href} returns ${t.status}` });
      else if (t.doc?.metaRobots?.noindex) bad.push({ url, note: `target ${h.href} is noindexed` });
      else if (t.doc?.canonical?.href && helpers.norm(t.doc.canonical.href) !== helpers.norm(h.href)) {
        bad.push({ url, note: `target ${h.href} canonicalizes away to ${t.doc.canonical.href}` });
      }
    }
  }
  if (!bad.length) return res(id, 'pass', 'All in-crawl hreflang targets are absolute, 200, indexable and self-canonical.');
  return res(id, 'fail', `${bad.length} unhealthy hreflang target(s) — one bad target voids the entire cluster: ${bad[0].note}`, bad);
}

function hreflangDelivery({ helpers, crawl }, id) {
  const headPages = hreflangClusters(helpers.pages).size;
  const headerPages = helpers.pages.filter((p) => /rel="?alternate"?/i.test(p.headers?.link || '')).length;
  const sitemapXhtml = (crawl.sitemaps || []).some((s) => s.hasXhtmlLinks);
  const methods = [];
  if (headPages) methods.push(`HTML head links (${headPages} pages)`);
  if (headerPages) methods.push(`HTTP Link headers (${headerPages} pages)`);
  if (sitemapXhtml) methods.push('sitemap xhtml:link');
  if (!methods.length) return res(id, 'not_applicable', 'No hreflang delivery detected at all.');
  if (methods.length === 1) return res(id, 'pass', `One delivery method site-wide: ${methods[0]}.`);
  return res(id, 'fail', `Mixed hreflang delivery methods: ${methods.join(' + ')} — mixing causes partial parsing; pick exactly one.`);
}

function detectIntlStructure(helpers) {
  const locales = new Set();
  for (const p of helpers.pages) {
    const m = p.url.match(/^https?:\/\/[^/]+\/([a-z]{2}(?:-[a-z]{2})?)\//i);
    if (m && VALID_LANG.test(m[1])) locales.add(m[1]);
  }
  if (locales.size) return `locale subfolders (${[...locales].join(', ')})`;
  return 'single-locale site (no subfolder/subdomain locale pattern in the crawl)';
}

export default { checkers };
