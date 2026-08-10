# HMX-Global Engineering website

Corrected static site addressing the **2026-08-10 re-verified micro audit** (68 issues). Source zip was not available in this environment — site rebuilt from audit findings + prior strategy materials.

## Serve locally

```bash
cd hmx-global-website
python3 -m http.server 8080
# open http://127.0.0.1:8080/
```

Rebuild after editing `scripts/build_site.py`:

```bash
python3 scripts/build_site.py
```

## P1 fixes included

| ID | Fix |
|---|---|
| BUG-01 / CONV-01 / NEW-06 | FormSubmit → `info@hmx-global.com`; no Formspree placeholder; no `data-netlify` conflict; no public “before launch” note |
| BUG-02 / A11Y-02 / NEW-03 | Blog has `<main id="main">` + real posts + RSS |
| BUG-03 / BUG-05 | Breadcrumb `item` URLs point to the current page |
| BUG-04 / A11Y-01 | `aria-current="page"` on active primary nav |
| SCHEMA-01 / BRAND-01 | No self-`reviewedBy`; Waqas title consistent: Founder & Principal |
| SCHEMA-02 | Organization `logo` is `ImageObject` with width/height |
| SCHEMA-04 | Location `areaServed` is country-specific |
| SCHEMA-08 | Canonical `FAQPage` on `/faq/` only (homepage has no FAQPage) |
| NEW-05 | Removed `priceRange: "$$"` |
| SEO-06 / AEO-06 | `availableLanguage: ["en"]` only |
| SEO-05 | `og:locale` on all pages |
| SEO-07 | Flagship at `/infrastructure-tunnel-bim/` (directory, not `.html`) |
| CONTENT-* | Blog, guide, team, pricing numbers, project pages, unique infra FAQs, market-specific location copy |
| CONV-* | Pilot section with action; contact CTA not self-loop; company/scoping fields + file upload |
| PERF-05 | `prefers-reduced-motion` overrides |
| SEO-01 | Body `<img>` visuals (SVG) on home, projects, services |

## Still requires you (not inventable)

1. Confirm FormSubmit for `info@hmx-global.com` (first submission email).
2. Add real phone / WhatsApp when you have a business line (schema intentionally omits fake `telephone`).
3. Replace SVG project visuals with real model screenshots / photos.
4. Publish remaining named engineer bios + cert numbers when verified.
5. GA4 / GTM / Search Console.
6. Point `hmx-global.com` DNS at this static host (Netlify/Cloudflare/S3/etc.).
7. If you prefer Formspree, replace the FormSubmit action with your real form ID only — never leave a placeholder.

## Note on Scan to BIM Studios

The separate encyclopedia + studio build remains under `/workspace/site/` (PR #1). This folder is the **HMX-Global** production site structure from the micro audit.
