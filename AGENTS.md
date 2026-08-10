# Scan to BIM Studios — Knowledge Pedia

Wikipedia-style static content site (471 semantic wiki articles, 10 topic hubs, glossary, contact page) targeting SEO keyword coverage for Scan-to-BIM / BIM / digital twins.

## Cursor Cloud specific instructions

- This is a **dependency-free static site**. There is no package manager, lockfile, database, or backend — only Python 3 (stdlib) is required, and it is preinstalled. There is nothing to `install`; the update script is effectively a no-op verification.
- Serve the site in development with the built-in HTTP server (see `README.md`): `cd site && python3 -m http.server 8080`, then open `http://127.0.0.1:8080/`. All pages are pre-generated static HTML under `site/`, so there is no build/watch step and no hot reload — edit files under `site/` and just refresh the browser.
- The only "app" behavior is client-side vanilla JS in `site/assets/js/pedia.js` powering the live search/filter on the hub and glossary pages (`data-pedia-search` / `data-search-item`). Test it by loading `/glossary/index.html` and typing in the search box; the list filters live.
- **Lint/test/build:** there is no lint suite, no automated test suite, and no build system for the served site. Validation is manual (serve + browse).
- `scripts/build_pedia.py` is an **optional** content regenerator that rewrites everything under `site/` from keyword data. It hard-codes its input path as `/tmp/kw_pages.json` (`PAGES = json.loads(Path("/tmp/kw_pages.json").read_text())`), so it will fail with a `FileNotFoundError` unless that file exists. Do NOT run it just to serve the site — the site is already generated and committed. Only run it when intentionally regenerating content and after producing `/tmp/kw_pages.json`.
- `docs/HMX_Leadership_Gap_Closure_Plan.html` is a standalone internal document (`noindex`), not wired into the site navigation or the build pipeline; open it directly if needed.
