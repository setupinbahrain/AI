# Backlink Console

A self-hosted, all-in-one backlink dashboard built on the conclusions of
[the research](../backlink-reset-apps-research.md): automate the **process**
of link building — monitoring, reclamation, indexing, auditing — never the
**placement** of links.

## Modules

| Tab | What it does | Category from the research |
|---|---|---|
| **Monitor** | Import backlinks (GSC CSV export or URL list), crawl each linking page, verify live/lost, dofollow/nofollow, anchor text; daily automatic re-checks | Analysis |
| **Reclaim** | Links that drop or flip to nofollow are auto-queued with the exact reason (`404`, `link_removed`, `nofollow_flip`, `anchor_changed`); outreach templates + status tracking | Link reclamation (highest ROI) |
| **Indexer** | Submits **your own** URLs via the official IndexNow protocol; verifies third-party backlink pages are crawlable ("bot visited") | Indexing (honest half only) |
| **Audit & Disavow** | Transparent heuristic toxicity scoring (risky TLDs, no HTTPS, link-farm density, spam vocabulary — with reasons shown), Google-format `disavow.txt` generation | Disavow (defensive) |

## What it deliberately does NOT do

- No automated link placement (GSA/Money Robot territory — spam per Google's policy).
- No force-indexing of pages you don't own (IndexNow requires the key file on the
  submitted host, and we honor that).
- No black-box scores — every toxicity point has a stated reason.

## Run it

```bash
cd backlink-console
npm install
npm start          # http://localhost:3000
```

Requires Node 18+. Data lives in a local SQLite file (`data.sqlite`).

## Workflow

1. **Add your site** (domain) in the header.
2. **Import backlinks**: in Google Search Console go to *Links → Top linking
   pages → Export*, paste the CSV. (Google does not expose the links report via
   API — CSV import + our own re-crawler is the same architecture commercial
   monitors use.) Plain URL lists and `source,target,anchor` CSV rows also work.
3. **Re-check all links** — each linking page is crawled and verified. Stale
   links re-check automatically every 24 h (`RECHECK_HOURS` env var to change).
4. Work the **Reclaim** queue when links drop: copy the outreach note, contact
   the site, mark Contacted / Recovered / Ignore.
5. **Indexer**: serve `/<your-key>.txt` on your domain (key shown in the tab),
   then submit new/updated URLs of your own site to IndexNow.
6. **Audit**: preview the disavow file at your chosen threshold. Only upload to
   GSC with clear evidence of a manual action or negative SEO — disavowing good
   links harms you.

## API surface

All JSON under `/api`:

- `POST /api/projects` `{domain}` · `GET /api/projects` · `GET /api/projects/:id/summary`
- `POST /api/projects/:id/backlinks/import` `{text}` · `GET /api/projects/:id/backlinks[?status=|queue=reclaim]`
- `POST /api/backlinks/:id/check` · `POST /api/projects/:id/check-all` · `PATCH /api/backlinks/:id` `{outreach_status,notes}`
- `GET /api/projects/:id/disavow?threshold=50[&download=1]`
- `POST /api/projects/:id/indexer/submit` `{urls[], kind:"own"|"backlink"}` · `GET /api/projects/:id/indexer/submissions`
- `GET /api/settings/indexnow-key` · `GET /:key.txt` (IndexNow verification file)
