# SEO Audit & Fix Bot — Architecture Contract

Every module MUST conform to this document. It is the single source of truth for
interfaces. If you need something another module owns, import it by the exact path
and signature written here — do not redefine it.

## Product summary

A self-hosted web app ("Local Pack Auditor") that:

1. **Audits** any website page-by-page against the complete 752-check master
   checklist in `docs/checklist/` (engineers 1–6). Every check is present in the
   registry. Checks that can be evaluated by crawling are automated; checks that
   need external data (GSC, GA4, GBP, Ahrefs…) are `assisted`; process/off-site
   checks are `manual` — all are shown with **what the issue is and how to
   resolve it**.
2. **Fixes** server-side issues over SSH (user pastes host + username + private
   key). Detects the stack (nginx/apache, WordPress), builds a dry-run fix plan
   from audit findings, applies whitelisted fixes with backups, supports rollback.
3. **Re-audits** and renders a before/after comparison (score deltas, per-check
   transitions fail→pass).
4. **Creates content** (service pages, location pages, blog articles) that
   complies with the on-page/content/AI-layer checks, validated locally by the
   same checkers before it is handed to the user.
5. Is **API-frugal**: deterministic checks first; HTTP fetches cached on disk by
   URL + content hash with conditional revalidation; LLM (Anthropic API) used
   only for judgment checks and content generation, always cached by prompt
   hash; re-audits only refetch changed pages and only re-run checks affected
   by applied fixes when "incremental" is chosen.

## Runtime

- Node.js ≥ 20, ESM (`"type": "module"`). Plain JS, no TypeScript, no build step.
- Server: Express on `process.env.PORT || 4700`, entry `server.js`.
- UI: static files in `public/` (vanilla HTML/CSS/JS, no framework, no CDN).
- Persistence: JSON files under `data/` via `src/store/db.js`. `data/` is
  gitignored.
- Rendering (optional): `playwright-core` with
  `executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium'`.
  Rendering must be OPTIONAL — everything must work without Chromium; when
  unavailable, render-dependent checks return `needs_data` with guidance.
- Dependencies are FROZEN to what `package.json` lists. Do not add any, do not
  run npm install, do not edit package.json.

## Directory & file ownership (disjoint — write only inside your assignment)

```
server.js                      # owner: server-ui agent
src/routes/*.js                # owner: server-ui agent
src/store/db.js                # owner: server-ui agent
public/*                       # owner: server-ui agent

src/registry/engineer1..6.js   # owner: registry agents (one file each)
src/registry/index.js          # owner: orchestrator (already written)

src/crawler/fetcher.js         # owner: crawler agent
src/crawler/crawler.js         # owner: crawler agent
src/crawler/parse.js           # owner: crawler agent
src/crawler/render.js          # owner: crawler agent

src/audit/engine.js            # owner: audit-core agent
src/audit/scoring.js           # owner: audit-core agent
src/audit/compare.js           # owner: audit-core agent
src/audit/checkers/technical.js    # owner: checkers-technical agent (robots/crawl/sitemaps/redirects/security/edge/indexation)
src/audit/checkers/onpage.js       # owner: checkers-onpage agent (titles/meta/headings/urls/links/images/content/CRO-on-page/trust/accessibility-lite)
src/audit/checkers/schema.js       # owner: checkers-schema agent (all structured data + canonicals + hreflang)
src/audit/checkers/ai-layer.js     # owner: checkers-ai agent (AI crawler access, parsability, chunk hygiene, llms.txt)
src/audit/checkers/local.js        # owner: checkers-ai agent (on-site local: NAP, location pages, embedded map, tel:, LocalBusiness depth)
src/audit/checkers/performance.js  # owner: checkers-performance agent (CWV lab + CrUX/PSI optional, asset weight, compression, caching)

src/fixer/ssh.js               # owner: fixer agent
src/fixer/detect.js            # owner: fixer agent
src/fixer/planner.js           # owner: fixer agent
src/fixer/fixes/*.js           # owner: fixer agent

src/ai/client.js               # owner: content agent (shared LLM client)
src/content/generator.js       # owner: content agent
src/content/templates.js       # owner: content agent
src/content/validator.js       # owner: content agent

test/fixture-site/*            # owner: integration (orchestrator)
```

## Check registry format (`src/registry/engineerN.js`)

Each file: `export default [ /* check objects */ ]`, one object per numbered
check in the matching `docs/checklist/engineerN.md`, ids preserved EXACTLY.

```js
{
  id: 1,                       // integer, the number in the master checklist
  engineer: 1,                 // 1..6
  section: "Robots, crawl, crawl budget",   // the ## heading it sits under
  priority: "P0",              // "P0" | "P1" | "P2"
  flags: ["LP"],               // subset of ["LP","AI"], [] if none
  title: "robots.txt healthy at every hostname variant",  // short (<80 chars), human title
  requirement: "robots.txt returns 200, under 500KB, at root of every hostname variant; zero parse errors.", // full normative statement, faithful to source
  howToCheck: "Fetch robots.txt on all hostname variants; assert 200, size <500KB, parseable. In GSC: Settings → robots.txt report.", // measurement method from source
  issue: "…",                  // what it means when this check fails (consequence)
  fix: "…",                    // concrete resolution steps
  detection: "auto",           // "auto" (crawl-derivable) | "assisted" (needs GSC/GA4/GBP/Ahrefs/log data) | "manual" (process/off-site)
  scope: "site",               // "site" (one result for the site) | "page" (evaluated per page)
  autoFix: "robots",           // fixer id from the vocabulary below, or null
}
```

Rules for registry authors:
- EVERY numbered check in your source file appears. No merging, no skipping.
- `requirement`/`howToCheck`/`issue`/`fix` must be specific and faithful to the
  source text (thresholds, exact header names, exact factor scores). `fix` must
  be actionable ("Add X to Y", "Set Z"), not "improve".
- `detection: "auto"` ONLY if the fact is observable by fetching the site itself
  (HTML, headers, robots.txt, sitemaps, TLS). GSC/GA4/GBP/Ahrefs/logs/YouTube/
  Reddit/etc. → `assisted`. Pure process/strategy → `manual`.
- `autoFix` only where an SSH fix module could genuinely remediate (see
  vocabulary). Otherwise null.

### autoFix vocabulary (fixer ids)

`robots` (robots.txt content), `sitemap` (generate/repair XML sitemaps),
`redirects` (301 rules, canonical host, chain flattening), `headers` (security/
cache/HSTS/X-Robots-Tag via nginx/apache/.htaccess), `meta` (title/description/
meta-robots/canonical tags via WP or HTML edit), `schema` (inject/repair
JSON-LD), `content` (on-page HTML content edits), `images` (alt text, lazy-load,
dimensions attrs), `performance` (compression, caching, preload), `hreflang`,
`llms` (llms.txt), `nap` (footer NAP block), `wordpress` (WP-CLI based
meta/canonical/robots changes). Nothing outside this list.

## Crawler (`src/crawler/`)

```js
// fetcher.js
export async function fetchUrl(url, {method='GET', headers={}, userAgent, timeoutMs=20000, cache=true, maxBytes=5_000_000} = {})
// -> { url, finalUrl, status, headers /*plain lowercased object*/, body /*string|null*/,
//      redirectChain: [{url,status,location}], fromCache, fetchedAt /*ISO*/, bytes, error /*string|null*/, tlsInfo /*{protocol, validTo}|null for https roots*/ }
// Disk cache in data/cache/http/ keyed by sha256(method+url+userAgent). Honors ETag/Last-Modified
// revalidation when cache entry exists. `cache:false` bypasses. NEVER throws — returns error field.

// parse.js
export function parsePage(url, html)
// -> PageDoc (see below). Pure function, cheerio-based.

// crawler.js
export async function crawlSite(startUrl, opts, onProgress)
// opts: { maxPages=150, maxDepth=5, includeSubdomains=false, renderSample=true, respectRobots=true, concurrency=5 }
// onProgress: (event) => void  where event = {type:'page'|'phase'|'warn', url?, done?, total?, message?}
// -> CrawlResult
```

`PageDoc` (produced by `parsePage`, the shape ALL page checkers consume):

```js
{
  url, // normalized absolute
  title: {text, length} | null,
  metaDescription: {text, length} | null,
  metaRobots: {content, noindex, nofollow} | null,     // from <meta name=robots>
  xRobotsTag: null,                                    // filled by crawler from headers
  canonical: {href, absolute} | null,                  // first rel=canonical in <head>
  canonicalCount: number,
  h1: [{text}], headings: [{level, text, id}],         // document order
  lang: string|null, dir: string|null,
  hreflang: [{lang, href}],
  links: [{href /*absolute*/, raw, text, rel, nofollow, internal, position /*'nav'|'header'|'footer'|'content'|'aside'*/}],
  images: [{src, alt /*string|null = missing attr*/, width, height, loading, fetchpriority, srcset, sizes}],
  scripts: [{src, inline, bytes, type, async, defer}],
  stylesheets: [{href, media}],
  jsonLd: [ {raw, parsed /*object|null*/, error /*string|null*/} ],
  microdataTypes: [string], rdfaTypes: [string],
  openGraph: {…}, // property->content
  text: string,          // visible text content (nav/script/style stripped)
  wordCount: number,
  paragraphs: [string],  // visible <p>/<li> texts in order
  tables: [{headerCells:[string], rows:number, cols:number, hasThead:bool, hasThScope:bool, precededByText:string|null}],
  semantics: {main:bool, article:bool, nav:bool, header:bool, footer:bool},
  breadcrumbHtml: bool,       // heuristic: nav[aria-label*=breadcrumb] or .breadcrumb
  telLinks: [string], mailtoLinks: [string], waLinks: [string],
  forms: [{action, method, fields:[{name,type,required,inputmode,autocomplete}], hasRecaptchaV2:bool}],
  iframes: [{src, loading, isGoogleMap:bool}],
  mixedContentCandidates: [string],  // http:// subresource URLs referenced from https page
  hasViewportMeta: bool, viewportContent: string|null,
  favicons: [string],
  htmlBytes: number,
  napCandidates: {phones:[string], addressesText:[string]},  // regex-extracted from footer/body
  headingAnswers: [{heading, firstWords /*first ~60 words after heading*/, wordsToFirstText}],
  fold: {h1Present:bool, ctaPresent:bool, telPresent:bool},   // heuristic on first ~600px worth of markup order
}
```

`CrawlResult`:

```js
{
  startUrl, origin, finalOrigin, startedAt, finishedAt,
  robots: {url, status, body, bytes, parsed /*robots-parser instance NOT stored; store rules summary*/,
           groups:[{agents:[..], allow:[..], disallow:[..], crawlDelay}], sitemapUrls:[..], parseErrors:[..]},
  llmsTxt: {status, body|null},
  variants: [ {variant /*'http://', 'https://www.' etc*/, url, status, redirectChain, finalUrl} ], // all 8 combos tested
  bareIp: {tested:bool, status:number|null},
  sitemaps: [ {url, status, bytes, urlCount, type:'index'|'urlset'|'invalid', lastmodPresent:bool,
               entries:[{loc, lastmod}] /* capped at 5000 */, errors:[..]} ],
  pages: [ {  // one per crawled page
     url, status, headers, redirectChain, contentHash, fetchedAt, depth, discoveredFrom,
     doc: PageDoc|null,           // null for non-HTML or errors
     renderedDoc: PageDoc|null,   // only for the render sample
     renderDelta: {rawWords, renderedWords, rawLinks, renderedLinks} | null,
     isHtml: bool, bytes,
  } ],
  brokenLinks: [ {from, to, status} ],       // internal links to 4xx/5xx (checked via cached HEAD/GET)
  redirectedLinks: [ {from, to, status, location} ],
  externalSample: [ {url, status} ],          // sampled outbound links checked
  botAccess: [ {bot:'Googlebot'|'Bingbot'|'GPTBot'|'OAI-SearchBot'|'ChatGPT-User'|'ClaudeBot'|'Claude-SearchBot'|'Claude-User'|'PerplexityBot'|'Perplexity-User'|'CCBot'|'Google-Extended'|'Amazonbot'|'Meta-ExternalAgent'|'Applebot-Extended'|'Bingbot',
                 allowedByRobots:bool, fetchStatus:number|null /* homepage fetched with that UA */} ],
  security: {https:bool, tlsProtocol, certValidTo, hsts:string|null, mixedContentPages:number},
  stats: {pagesCrawled, pagesFailed, totalBytes, fromCacheCount},
}
```

Crawler behavior requirements:
- Normalize URLs (strip fragments, sort nothing, keep query). Same-origin only
  unless includeSubdomains.
- Test all 8 host/protocol/trailing-slash variants of the start URL.
- Fetch robots.txt (+ per-bot allow simulation with robots-parser), llms.txt,
  sitemap.xml and any sitemaps referenced in robots (recurse sitemap indexes).
- Fetch homepage once per bot UA in `botAccess` (cache on).
- Render sample when Playwright/Chromium available: homepage + up to 5 deepest
  templates; produce renderedDoc + renderDelta. Otherwise leave null.
- Politeness: concurrency cap, 200ms min gap per host, obey robots for our
  own default UA when respectRobots (still always fetch robots/sitemaps).

## Audit engine (`src/audit/`)

```js
// engine.js
export async function runAudit(crawl, options, onProgress)
// options: { llm: LlmClient|null, psiApiKey: string|null, incremental: {previousAudit, changedCheckIds}|null,
//            business: {name,phone,address,city}|null  /* user-declared NAP for byte-compare checks */ }
// -> Audit
export function listCheckers() // -> Map<checkId, fn> merged from all checker files

// A checker: async (ctx) => CheckResult | CheckResult[] (array only for scope:'page' checks, one per affected page)
// ctx: { crawl, registryEntry, options, helpers, results /* map of already-computed results, ordered by id */ }
```

`CheckResult`:

```js
{
  id: 95,
  status: 'pass' | 'fail' | 'warn' | 'needs_data' | 'not_applicable',
  evidence: "Footer NAP found on 12/12 pages but phone differs from declared GBP phone: +973… vs +973…",
  affected: [ {url, note} ],   // [] allowed; capped at 50 entries
  metrics: {…}|null,           // free-form numbers used by the UI (e.g. {avgTitleLength: 61})
}
```

Engine rules:
- Iterate registry ids in order. If a checker exists for the id → run it
  (try/catch; a thrown error becomes `needs_data` with the error in evidence).
- If no checker: status = `needs_data` for `assisted`, `manual_review` is NOT a
  status — use `needs_data` for assisted and `manual` stays `needs_data` too,
  with evidence = "Requires <source>. " + howToCheck. (UI groups by detection.)
- Attach registry metadata to each result when serializing
  (`{...registryEntry, result}`) — UI reads one flat array.
- Incremental mode: copy results from previousAudit for ids NOT in
  changedCheckIds; only re-run the changed set.

`Audit` (what `runAudit` returns and the store persists):

```js
{
  id, url, startedAt, finishedAt, options:{...safe subset, never keys},
  crawlStats: crawl.stats, pagesAudited: n,
  results: [ {...registryEntry, result: CheckResult} ],   // ALL 752, ordered by id
  score: Score,
}
```

```js
// scoring.js
export function scoreAudit(results) // -> Score
// Score = { total: 0-100, byEngineer: {1..6:{score,pass,fail,warn,needsData,na}},
//           byPriority: {P0:{...},P1:{...},P2:{...}}, autoChecked, assistedPending, manualPending,
//           weights: {P0:5,P1:2,P2:1} }
// total = weighted pass / weighted (pass+fail+warn) over auto-evaluated checks only
// (needs_data / not_applicable excluded). warn counts 0.5 pass weight.

// compare.js
export function compareAudits(before, after)
// -> { beforeId, afterId, scoreBefore, scoreAfter, delta,
//      transitions: {fixed:[ids], regressed:[ids], unchanged_fail:[ids], newly_checked:[ids]},
//      perCheck: [ {id, title, priority, before:status, after:status} ] }
```

## Fixer (`src/fixer/`) — SSH remediation bot

Security model (NON-NEGOTIABLE):
- Private key + passphrase live ONLY in an in-memory session map keyed by a
  random sessionId. NEVER written to disk, NEVER logged, NEVER serialized into
  the store. Fix reports must redact credentials.
- Only whitelisted fix modules run. Each fix module declares the exact shell
  commands / file edits it will make; the plan is shown to the user (dry-run)
  before apply.
- Every modified remote file is backed up first to
  `~/.seo-audit-backups/<timestamp>/<path>` on the server; `rollback` restores.
- Config changes are validated (`nginx -t`, `apachectl configtest`) before
  reload; on validation failure restore backup and report.

```js
// ssh.js
export function createSession({host, port=22, username, privateKey, passphrase}) // -> {sessionId}
export async function connect(sessionId)        // establishes NodeSSH conn, throws on auth failure
export async function exec(sessionId, cmd, {cwd, timeoutMs}={}) // -> {code, stdout, stderr}
export async function readFile(sessionId, path)  // -> string|null
export async function writeFile(sessionId, path, content, {backup=true}) // backs up then writes (sftp)
export function closeSession(sessionId)
export function getSession(sessionId)            // -> {host, username, stack} (no key material)

// detect.js
export async function detectStack(sessionId)
// -> { os, webserver:'nginx'|'apache'|'litespeed'|'caddy'|'unknown', webserverConf:[paths],
//      docroots:[{path, domain}], cms:'wordpress'|'static'|'unknown', wpCli:bool, wpPath:string|null,
//      sudo:bool, phpVersion:string|null }

// fixes/<fixerId>.js — one module per autoFix vocabulary id, each:
export default {
  id: 'robots',
  title: 'Repair robots.txt',
  handles: [1,2,3,4,5,6,317,319],   // check ids this module can remediate
  async plan({findings, stack, session, audit}) 
  // findings = failing results whose registry autoFix === this id
  // -> [ {actionId, checkIds, description, risk:'low'|'medium'|'high',
  //       preview: {file, before, after} | {command} } ]   // exact change preview
  async apply({session, actions, stack})  // -> [ {actionId, ok, output, backupPath|null} ]
}

// planner.js
export async function buildPlan(sessionId, audit)   // groups failing autoFix-able checks → fix modules → plan items
// -> FixPlan { id, sessionId, host, createdAt, items:[planItem+moduleId], skipped:[{checkId, reason}] }
export async function applyPlan(sessionId, plan, {only:[actionIds]|null})
// -> FixReport { planId, appliedAt, results:[...], backups:[...], errors:[...] }
export async function rollback(sessionId, fixReport)
```

Fix modules to implement (minimum): `robots`, `redirects`, `headers`, `meta`
(WordPress via WP-CLI when available; static HTML via careful tag replacement),
`schema` (inject LocalBusiness/Organization JSON-LD server-side), `sitemap`
(generate from crawl data + upload + reference in robots), `performance`
(enable gzip/brotli, cache headers, HSTS via webserver conf), `images`
(loading=lazy + width/height attrs on static HTML), `nap` (footer NAP include
on WP themes / static), `llms` (write llms.txt), `wordpress` (shared WP-CLI
helpers usable by other modules).

## LLM client (`src/ai/client.js`) — API frugality core

```js
export function createLlmClient({apiKey, model='claude-sonnet-5', cacheDir='data/cache/llm', maxCallsPerAudit=10})
// -> { complete({system, prompt, maxTokens, json:bool}) -> Promise<string|object>,
//      stats() -> {calls, cacheHits, tokensIn, tokensOut} }
```

- Disk cache keyed by sha256(model+system+prompt); identical requests never
  re-bill.
- Hard budget: after `maxCallsPerAudit` live calls, further `complete()` calls
  throw `LlmBudgetExceeded` — checkers catch it and degrade to `needs_data`
  with evidence "LLM budget reached; re-run with higher budget".
- If no apiKey configured, `createLlmClient` returns null and everything
  degrades gracefully (checks become needs_data with guidance; content
  generator falls back to deterministic templates).
- Batching helper: `judgeBatch(items, rubric)` sends up to 20 items in ONE call
  and parses a JSON array back.

## Content creator (`src/content/`)

```js
// generator.js
export async function generateContent(brief, llm /* may be null */)
// brief: { type:'location'|'service'|'blog'|'faq', business:{name, category, city, region, country, phone, address, url, sameAs:[..]},
//          keyword, secondaryKeywords:[..], neighborhoods:[..], landmarks:[..], testimonials:[..], staff:[..],
//          uniqueFacts:[..], priceRange, wordTarget=900, language='en' }
// -> { html, // full standalone page body (no <html> wrapper): h1, answer-first intro, question-form H2/H3 with slugified ids,
//            // key-facts block, tables where comparative, FAQ section, NAP block, LocalBusiness JSON-LD <script>, breadcrumb schema
//      title, metaDescription, slug,
//      checklist: [ {checkId, note} ],   // which content checks this document was built to satisfy
//      validation: ValidationReport }
```

Generator MUST enforce (deterministically, post-LLM or in templates): title
50–60 chars with keyword in first 40 and city; meta 120–155; one H1 distinct
from title; question-form H2s with ≤25-words-to-answer; no section-opening
pronouns (It/This/They…); H2 sections 200–400 words; sentences avg ≤22 words;
each li ≥8 words; stable slug ids on headings; key-facts block if >1200 words;
entity naming in every H2 block; NAP text block; LocalBusiness JSON-LD with
@id graph + geo placeholder + openingHoursSpecification; no FAQPage-schema
expectations (visible Q&A instead); answer-first first sentence under each H2.

```js
// validator.js
export function validateContent({html, title, metaDescription}, brief)
// -> ValidationReport { passed:[checkId], failed:[{checkId, note}], warnings:[...] }
// Reuses parsePage + the same rule logic (import from checkers where exported as pure helpers).
```

`templates.js`: deterministic no-LLM fallback templates with slot-filling from
the brief (must produce a passing ValidationReport too).

## Store & server

```js
// src/store/db.js
export const db = {
  saveAudit(a), getAudit(id), listAudits(),        // audits stripped of raw HTML bodies (keep results+stats)
  savePlan(p), getPlan(id), saveFixReport(r), listFixReports(auditId),
  saveContent(c), listContent(), getSettings(), saveSettings(s),  // settings: {anthropicApiKey, psiApiKey, model, business:{...}}
  saveCrawlSummary(auditId, summary)
}
// JSON files under data/, atomic writes (tmp+rename), no external DB.
```

REST API (all JSON; long operations are jobs):

```
GET  /api/registry                      → full 752-check registry
POST /api/audits {url, options}         → {jobId, auditId}
GET  /api/jobs/:id                      → {state:'running'|'done'|'error', progress:{done,total,message}, result?}
GET  /api/audits                        → list summaries
GET  /api/audits/:id                    → full audit
POST /api/audits/:id/reaudit {mode:'full'|'incremental'} → {jobId, auditId}
GET  /api/compare?before=&after=        → compare result
POST /api/fixer/sessions {host,port,username,privateKey,passphrase} → {sessionId, stack}  (connects + detects)
DELETE /api/fixer/sessions/:id
POST /api/fixer/plan {sessionId, auditId} → FixPlan
POST /api/fixer/apply {sessionId, planId, only?} → FixReport
POST /api/fixer/rollback {sessionId, reportId} → result
POST /api/content {brief}               → generated content record
GET  /api/content                       → list
GET  /api/settings / PUT /api/settings
```

Jobs: in-memory map `{id, state, progress, result}`; audits run async;
progress callbacks update the job. UI polls.

## UI (public/) — single-page dashboard, tabs:

1. **Audit** — URL input + options (max pages, business NAP fields); progress
   bar; results view: score dial, per-engineer bars, filter by
   priority/status/flag/engineer/detection; each check row expands to show
   requirement, evidence, affected URLs, **Issue** and **How to fix**; search box.
   Group headers use the six engineer names from the checklist.
2. **Fix bot** — SSH form (host/port/user/private key textarea/passphrase) with
   an explicit consent checkbox ("I own or am authorized to modify this
   server"); stack detection card; dry-run plan table with per-item previews
   (before/after diffs) and per-item checkboxes; Apply; live log; Rollback.
3. **Before / After** — pick two audits (or auto after fix+reaudit): score
   delta cards, fixed/regressed lists, per-check transition table.
4. **Content creator** — brief form; generates; shows rendered preview +
   HTML source + validation report (which checks pass); copy/download buttons.
5. **Settings** — Anthropic API key, model, PSI API key, LLM budget/audit,
   default business NAP. Shows LLM cache-hit stats (API frugality meter).

Style: clean dark dashboard, system fonts, no external assets. Everything
keyboard-accessible. Status colors: pass #22c55e, fail #ef4444, warn #f59e0b,
needs_data #64748b, n/a #334155.

## Project memory (`src/store/projects.js`) — the app memorises every site

A **Project** is the persistent memory for one website, keyed by normalized
origin (slug = hostname without `www.`). Projects are created automatically on
the first audit of an origin and enriched on every subsequent action. Owner:
integration (orchestrator) — implemented as a layer over `db.js`.

```js
// data/projects/<slug>.json
{
  id, slug, origin, name,            // name defaults to hostname, user-editable
  createdAt, updatedAt,
  business: {name, category, phone, address, city, region, country, sameAs: []},
                                     // NAP ground truth — prefills audits & content briefs
  server: {host, port, username, stack},
                                     // SSH coordinates + detected stack.
                                     // NEVER credentials: no privateKey, no passphrase, ever.
  settings: {maxPages, llmBudget},   // per-project overrides of global settings
  auditIds: [], fixReportIds: [], contentIds: [],
  lastAuditId, lastCrawlAt,
  checkOverrides: {                  // user-taught memory, applied to every future audit
    // [checkId]: {status: 'not_applicable'|'accepted_risk', note, at}
  },
  memory: {
    scoreHistory: [{auditId, at, total, p0Fails, p1Fails}],   // trend line
    contentBrief: {neighborhoods: [], landmarks: [], staff: [], uniqueFacts: [],
                   testimonials: []},        // remembered content-creator inputs
    observations: [],                // auditor-appended facts: detected CMS, sitemap layout,
                                     // "robots.txt repaired 2026-08-28", template families seen
    notes: [{at, text, source: 'user'|'auditor'}],
  },
}
```

```js
// src/store/projects.js
export function getOrCreateProject(origin)         // auto-create on first audit
export function getProject(idOrSlug), listProjects()
export function updateProject(id, patch)           // deep-merge; strips credential-shaped keys defensively
export function recordAudit(project, audit)        // append auditId + scoreHistory point,
                                                   // set lastAuditId/lastCrawlAt, auto-append an
                                                   // observation on big transitions (±10 score, P0 count change)
export function recordFixReport(project, report), recordContent(project, record)
export function setCheckOverride(id, checkId, {status, note}), clearCheckOverride(id, checkId)
export function applyOverrides(project, results)   // audit post-pass: overridden checks become
                                                   // status 'not_applicable' with the user's note in
                                                   // evidence (prefixed "Project memory:"), excluded from score
export function rememberBrief(project, brief)      // merge neighborhoods/landmarks/staff/etc. for next time
```

Wiring rules:
- `POST /api/audits` resolves the project first; `options.business` defaults
  from project memory; after the audit completes, `applyOverrides` runs, then
  `recordAudit`. The audit stores `projectId`.
- Re-audit + Compare default their "before" audit to the project's
  `lastAuditId` — the user never hunts for the baseline.
- Fixer: on connect, `server.host/port/username` + detected stack are saved to
  the project (key material is NOT); the SSH form prefills from memory and the
  user pastes only the key next time.
- Content creator: brief prefills from `business` + `memory.contentBrief`;
  submitted briefs are merged back via `rememberBrief`.
- UI: a Projects view (or selector in the Audit tab) listing projects with
  score-trend sparkline from `scoreHistory`; per-check "Mark not applicable /
  Accept risk" buttons on audit rows write `checkOverrides` with a required
  note; overridden rows render with a "remembered" badge and the note.
- API frugality: overridden checks are skipped by the engine on future audits
  (their checkers never run, no probes fired); project memory also lets
  incremental re-audits pick the right previous audit automatically.

REST additions:

```
GET  /api/projects                     → list (slug, name, origin, lastAuditId, trend)
GET  /api/projects/:id                 → full project (credentials never present)
PUT  /api/projects/:id                 → update name/business/settings/notes
POST /api/projects/:id/overrides       → {checkId, status, note}
DELETE /api/projects/:id/overrides/:checkId
```

## Conventions

- ESM imports with explicit `.js` extensions.
- Every module `node --check`-clean; no top-level awaits outside server.js.
- No network calls at import time. No `console.log` spam — use the passed
  onProgress/log callbacks.
- Errors: never crash the audit for one bad page/check; capture and continue.
- All timestamps ISO-8601 strings.
