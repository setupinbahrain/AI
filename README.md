# AI — News-Driven Page Generation Engine

Research and a working prototype of an engine that auto-creates website pages
from the latest news to capture organic traffic.

## Contents

- **`research/news-driven-page-generation.md`** — market research: the four
  categories of successful engines (programmatic giants, automated journalism,
  AI autobloggers, aggregators), traffic proof points, risks, and a reference
  architecture.
- **`research/news-driven-page-generation-autopsy.md`** — micro-level autopsy:
  block-by-block dissections of Wise, Zapier, TradingView, and Flashscore
  pages; pipeline internals of Arvow and United Robots; necropsies of the
  March 2024 deindexing wave and the Causal.app "SEO heist"; and the
  minimal-viable-engine spec the prototype implements.
- **`engine/`** — the prototype (Python 3.11+, stdlib only, no dependencies).

## Running the engine

```bash
python3 -m engine.build --offline   # demo build from fixtures/sample_feed.xml
python3 -m engine.build             # live build from Google News RSS lanes
```

Output lands in `site/` (static HTML + sitemaps); run state in `data/`.

## How it maps to the autopsy spec (Part D)

| Spec rule | Implementation |
|---|---|
| 1. Entity namespace first | `engine/config.py` — entity registry drives `/entities/{slug}/` |
| 2. Data feeds per block, suppress empty blocks | `engine/generate.py` — coverage-stats block, graceful degradation |
| 3. News fans out, never lands alone | `engine/quality.py` — `no-entity-match` is a publish blocker |
| 4. Generate only from verifiable events | `engine/ingest.py` — configured RSS/Atom lanes only |
| 5. Publish-blocking quality gates | `engine/quality.py` — thin-content, dedup (exact + Jaccard), citation, entity gates; rejects go to `data/review_queue.json` |
| 6. Domain circuit breaker | `engine/prune.py` — low-impression cohorts get `noindex` via `data/metrics.json` |
| 7. Conversion path wired to page data | entity-parameterized subscribe CTA in `engine/generate.py` |

Also emits `robots.txt`, `sitemap.xml`, and a Google News `news-sitemap.xml`
restricted to the 48-hour freshness window.

## Verified behavior

- Offline fixture run: 10 items fetched → 7 accepted; the near-duplicate,
  thin, and no-entity items rejected with named reasons.
- Live run against Google News RSS: 200 items fetched → only cleanly
  entity-attached stories accepted (word-boundary alias matching).
- Circuit breaker: an entity with 3 impressions in `data/metrics.json` renders
  with `noindex`; entities above the floor or without data stay indexed.
- Re-runs are idempotent: previously seen items are rejected as duplicates.
