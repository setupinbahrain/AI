# Scan to BIM Studios — Knowledge Pedia

Wikipedia-style semantic site for **maximum keyword coverage** across Scan-to-BIM, BIM, digital twins, and project controls.

Brand: **Scan to BIM Studios** (HMX removed)  
Working domain: `scantobimstudios.com` (confirm at registrar)

## What was built
- **471 semantic wiki articles** — one per Google Keyword Planner keyword from the uploaded CSVs
- **10 topic hubs** with filtered indexes + dense internal linking
- **A–Z glossary/index** of every article
- FAQ + Article JSON-LD on each wiki page
- Full `sitemap.xml`, `robots.txt`, `llms.txt`

## Preview
```bash
cd site && python3 -m http.server 8080
```
Open http://127.0.0.1:8080/

## Regenerate from keywords
```bash
python3 scripts/build_pedia.py
```
(Requires `/tmp/kw_pages.json` from the keyword parse step, or re-run the classifier first.)

## Architecture
| Path | Role |
|---|---|
| `/` | Pedia home + hubs + top-demand articles |
| `/hubs/*.html` | Topic authority hubs |
| `/wiki/{keyword}.html` | Deep semantic article per keyword |
| `/glossary/index.html` | Searchable full index |
| `/contact.html` | Contact / lead |

## SEO intent
Educate first (pedia), rank across the keyword graph via topical hubs + interlinks, convert via contact when buyers are ready.
