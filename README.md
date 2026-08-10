# HMX BIM — Leadership + earning website

This repo closes leadership gaps **without** diluting the plan to be the most visible, best-structured, infra-credible mid-tier BIM firm — and ships a conversion-first website.

## Documents
- `docs/HMX_Leadership_Gap_Closure_Plan.html` — operating plan (Tracks 0–8, capability gates, dual scoreboard)

## Website (`site/`)
Engineered Dark conversion MVP for working domain **hmxbim.com** (confirm at registrar):

| Page | Job |
|---|---|
| `index.html` | Brand hero, proof, CTA stack, on-page quote form, FAQ schema |
| `pricing.html` | Productised engagement models + pilot |
| `contact.html` | Quote + free pilot lead forms |
| `services/infrastructure-tunnel-bim.html` | Differentiator / GEO proof |
| `faq.html` | AEO FAQPage |
| `about/team.html` | Human-moat scaffolding (honest placeholders) |
| `llms.txt` / `sitemap.xml` / `robots.txt` | GEO + crawl |

### Preview locally
```bash
cd site && python3 -m http.server 8080
```
Open http://localhost:8080

Lead forms store submissions in `localStorage` under `hmx_leads` until CRM/email is wired.

## Principle
Visibility gets you found. Trust + delivery + conversion get you paid. Process IP keeps you leading.
