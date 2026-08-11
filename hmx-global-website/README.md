# HMX-Global Engineering website

Product-selling consultancy site: **32 encyclopedic product pages** (each ≥5,200 words) mapped from Keyword Planner clusters, plus dwell UX (mega-menu, motion, sticky CTA, calculator, quiz).

## Serve locally

```bash
cd hmx-global-website
python3 -m http.server 8080
```

Rebuild:

```bash
python3 scripts/build_site.py
python3 scripts/build_pedia.py
```

## What’s included

### Dwell / conversion layer
- Mega-menu + persona rows (Owners / Designers / Contractors)
- Motion: transitions, hover-lift, scroll-reveal, count-up metrics, dark engineered hero + tunnel motif
- Sticky floating **Get a quote** + **Email**
- Scan-to-BIM **cost calculator** (lead form) + BIM readiness quiz
- Related-product modules, tabs, sticky TOC + reading progress on pedias

### Product encyclopedia (`/products/`)
32 sellable consulting SKUs from keyword research (Scan-to-BIM, BIM Services, clash, 4D/5D/6D, infrastructure, tunnel, HBIM, ISO 19650, VDC, etc.). Each page has Article + Service + FAQ + Speakable schema.

### AEO / GEO / SEO
- `llms.txt` product catalog for AI crawlers
- Canonical FAQPage on `/faq/`; product FAQs on each pedia
- Country-specific location `areaServed`, ImageObject logo, no fake offices/phone
- Sitemap lastmod refreshed on build (71 URLs)

## Still needs you
1. Confirm FormSubmit for `info@hmx-global.com`
2. Real project photos/renders (SVG placeholders today)
3. WhatsApp business number (sticky uses email until then)
4. GA4 + DNS for `hmx-global.com`
