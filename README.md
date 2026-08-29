# Local Pack Auditor

A self-hosted SEO suite built around the complete **752-check 2026 master checklist**
(six engineers: Classic Organic · Local/International/E-commerce/Enterprise · AI Answer
Layer · Non-Google Surfaces · Measurement · PR/Entity/Brand/CRO/Reputation).

Four things in one dashboard:

1. **Auditor** — crawls a site page-by-page and evaluates **every one of the 752 checks**.
   Each check reports **what the issue is** and **how to resolve it**, with evidence and
   affected URLs. 222 checks are fully automated from the crawl; 352 need external data
   (GSC/GA4/GBP/Ahrefs…) and are reported as *assisted* with the exact measurement
   protocol in the evidence; 178 are *manual* process checks with concrete guidance.
   Nothing is silently skipped — all 752 always appear.
2. **SSH fixing bot** — paste host + username + private key, the bot detects the stack
   (nginx/apache, WordPress + wp-cli), builds a **dry-run plan** from the failing
   auto-fixable checks (robots.txt, redirects, headers, meta tags, JSON-LD injection,
   sitemaps, compression, NAP block, …), shows exact before/after previews, applies only
   what you tick, **backs up every file on the server first**
   (`~/.seo-audit-backups/<timestamp>/`), validates configs (`nginx -t` /
   `apachectl configtest`) before reloading, and supports rollback.
3. **Before / After** — one-click re-audit (full or incremental) with score deltas,
   fixed / regressed / still-failing transitions per check.
4. **Content creator** — generates location/service/blog/FAQ pages that are
   **validated against the checklist itself** (title/meta lengths, answer-first
   chunk hygiene, question-form headings with stable ids, no pronoun section openers,
   key-facts block, visible FAQ without FAQPage rich-result expectations, NAP block,
   LocalBusiness JSON-LD with @id graph + 6-decimal geo placeholder). Works without an
   API key (deterministic templates) — with a key it drafts richer copy in **one** LLM
   call per piece, then the deterministic enforcement pass guarantees compliance.

## Project memory — the app memorises every site

Every audited origin becomes a **project** (`Projects` tab):

- Business NAP ground truth (prefills byte-compare checks + content briefs)
- Full audit / fix / content history with a score-trend sparkline
- Remembered server coordinates + detected stack (**never** the key or passphrase)
- **Check overrides**: mark any check *not applicable* / *accepted risk* with a required
  note — future audits **skip it entirely** (no probes, no API spend) and show a
  "remembered" badge with your reason
- A memory timeline: auditor observations (score transitions, fix runs, stack
  detections) plus your own notes
- Remembered content-brief details (neighborhoods, landmarks, staff, testimonials)

## API frugality (built-in, not optional)

- **Deterministic first**: all 222 automatable checks run from the crawl with zero
  external API calls.
- **HTTP disk cache** with ETag/Last-Modified revalidation — re-audits only refetch
  changed pages; unchanged pages cost a 304.
- **Incremental re-audit** after fixes re-runs only the check ids the applied fix
  actions touched; everything else is copied from the previous audit.
- **LLM budget**: optional Anthropic key; hard cap per audit (default 10 calls),
  disk-cached by prompt hash (identical requests never re-bill), content pieces are
  one call each. The Settings tab shows live-calls vs cache-hits.
- **PSI/CrUX**: optional key, max 3 URLs per audit, disk-cached.
- **Project overrides** remove whole checks from future runs.

## Run it

```bash
npm install
npm start            # http://localhost:4700
```

Optional keys (Settings tab): Anthropic API key (content drafting + judgment checks),
PageSpeed Insights key (field Core Web Vitals). Both off by default; everything
degrades gracefully.

### Try it against the built-in fixture

```bash
node test/fixture-site/serve.js   # a site with ~25 seeded SEO defects on :4799
# then audit http://localhost:4799/ from the dashboard
```

### Useful scripts

```bash
npm run registry:verify   # asserts all 752 checks present and well-formed
npm run check             # node --check over every source file
node scripts/ui-smoke.mjs # headless-browser smoke test of the dashboard
```

## SSH fixer security model

- Credentials live **only in memory**, keyed by a random session id, auto-expiring;
  they are never written to disk, logged, echoed, or persisted with plans/reports
  (the store recursively strips credential-shaped keys as a second line of defense).
- Explicit consent checkbox; dry-run plan with per-action previews; whitelisted fix
  modules only — no arbitrary command execution derived from findings.
- Every touched file is backed up server-side first; config changes are validated
  before reload and rolled back automatically on validation failure; one-click
  rollback per fix report.
- Use it only on servers you own or are explicitly authorized to modify.

## Layout

```
docs/checklist/        the 752-check master checklist (ground truth, per engineer)
src/registry/          machine-readable registry: id, priority, LP/AI flags,
                       requirement, howToCheck, issue, fix, detection, autoFix
src/crawler/           polite cached crawler + HTML parser + optional Chromium render
src/audit/             engine, scoring, compare + checkers/ (6 modules)
src/fixer/             ssh, stack detect, planner + fixes/ (13 whitelisted modules)
src/content/           generator, deterministic templates, checklist validator
src/ai/                budgeted, disk-cached Anthropic client
src/store/             JSON persistence + project memory
src/routes/ server.js  REST API
public/                dashboard (vanilla JS, no build step)
test/fixture-site/     defect-seeded site for end-to-end verification
ARCHITECTURE.md        binding module contract
```
