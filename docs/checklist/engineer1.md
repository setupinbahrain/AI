# ENGINEER 1 — Classic Organic SEO

## Robots, crawl, crawl budget

1. `[P0]` robots.txt returns 200, under 500KB, at root of every hostname variant. GSC → Settings → robots.txt report, zero parse errors.
2. `[P0]` No Disallow on `/css/`, `/js/`, `/*.js$`, `/*.css$`, `/fonts/`, image CDN. Verify: URL Inspection → Live Test → Page resources, 0 blocked.
3. `[P0]` No staging `Disallow: /` in production. Daily curl with string assertion on an uptime monitor.
4. `[P1]` Sitemap directive present, absolute HTTPS, resolves 200.
5. `[P1]` No `Crawl-delay` (Googlebot ignores it). Control rate via 503/429.
6. `[P1]` No `noindex` in robots.txt — unsupported since 2019.
7. `[P1]` Googlebot not blocked by WAF. Reverse-DNS-validate Googlebot IPs in logs (`host <IP>` → `*.googlebot.com`, forward-confirm). Zero 403/429 to verified Googlebot in 30 days.
8. `[P1]` Under 15% of Googlebot requests hit non-indexable URLs in a 30-day log sample.
9. `[P1]` GSC Crawl Stats: host status Good on all three, avg response under 300ms, 5xx under 1%.
10. `[P2]` Top 20% of money URLs get ≥50% of Googlebot hits.
11. `[P2]` IndexNow on publish/update. Google Indexing API **only** for JobPosting/BroadcastEvent — anything else violates policy.

## Indexation

12. `[P0]` GSC indexed count within ±5% of canonical indexable URLs in sitemap.
13. `[P0]` Zero unintended noindex. Screaming Frog → Directives → filter Noindex, cross-check against allow-list.
14. `[P0]` Zero pages where `X-Robots-Tag: noindex` is set at edge but absent from HTML. `curl -I` on 50 URLs per template.
15. `[P1]` "Crawled – currently not indexed" under 10% of known URLs.
16. `[P1]` "Discovered – currently not indexed" under 5%. Fix with internal links, not more content.
17. `[P1]` Soft 404s = 0. Usual causes: empty search results, out-of-stock templates, JS "not found" on a 200.
18. `[P1]` "Duplicate, Google chose different canonical" = 0 on money pages.
19. `[P1]` Zero orphan pages that should rank. Screaming Frog + Crawl Analysis + GSC/GA4 API upload → Orphan URLs.
20. `[P1]` Every money page within 3 clicks of home. **[LP]** Location and service-area pages at depth ≤2.
21. `[P2]` Internal search results are `noindex, follow` + robots-disallowed.
22. `[P2]` Staging returns 401 or is IP-restricted, not just noindexed.

## Sitemaps

23. `[P0]` Sitemap contains only 200-status, self-canonical, indexable, non-redirecting URLs. Screaming Frog list mode → 100% "Indexable."
24. `[P1]` ≤50,000 URLs and ≤50MB uncompressed per file; index above that.
25. `[P1]` `<lastmod>` reflects real content change, not build timestamp. Spot-check 20 URLs.
26. `[P1]` Split by template (products, categories, blog, locations) so submitted-vs-indexed isolates the weak template. **[LP]** Dedicated `sitemap-locations.xml`.
27. `[P2]` Image sitemap where images drive traffic; video sitemap with `thumbnail_loc`, `duration`, `publication_date`.

## Rendering / JavaScript

28. `[P0]` Rendered HTML contains primary content and internal links. URL Inspection → Live Test → View Crawled Page, search for a distinctive sentence.
29. `[P0]` Screaming Frog JS-render vs text-only: word-count delta under 20%, link-count delta under 10%.
30. `[P0]` All internal nav is `<a href="/real-url">`. Zero onclick-only, `<div role="link">`, or `href="#"` on nav, pagination, facets.
31. `[P1]` Canonical in rendered DOM matches canonical in raw HTML.
32. `[P1]` No content requires interaction to enter the DOM. CSS-hidden accordions are fine; JS-fetch-on-click is not.
33. `[P1]` DevTools → disable JS → reload: title, H1, body, internal links still present.
34. `[P2]` No hash-fragment routing for indexable content. Zero hydration errors in console.

## Status codes and redirects

35. `[P0]` Exactly one 200-status hostname+protocol variant. Test all 8 combos (http/https × www/non-www × trailing/non-trailing slash) — 7 must 301 in one hop.
36. `[P0]` Zero redirect chains over 1 hop. Screaming Frog → Reports → Redirect Chains.
37. `[P0]` Zero redirect loops.
38. `[P0]` 404s return 404 or 410, not 200 with a "not found" template.
39. `[P1]` Zero internal links to redirecting URLs. Fix at source.
40. `[P1]` Zero internal links to 4xx/5xx.
41. `[P1]` 302/307 only for genuinely temporary moves — each one justified in writing.
42. `[P1]` HTTPS, valid cert, ≥TLS 1.2, HSTS `max-age=31536000`, zero mixed content.
43. `[P2]` Bare IP doesn't serve 200. Custom 404 carries nav and search. 503 + `Retry-After` during maintenance.

## Core Web Vitals

Thresholds are field data (CrUX), p75, 28-day rolling, **mobile**. Lab scores don't count for ranking.

44. `[P0]` LCP p75 ≤ 2.5s mobile.
45. `[P0]` INP p75 ≤ 200ms mobile.
46. `[P0]` CLS p75 ≤ 0.1 mobile.
47. `[P0]` GSC Core Web Vitals Mobile: 0 groups in Poor, ≥90% Good.
48. `[P1]` TTFB p75 ≤ 800ms. Above that, LCP ≤2.5s is arithmetically hard.
49. `[P1]` LCP subpart breakdown per template: TTFB, resource load delay, load duration, render delay. Render delay under 10% of LCP.
50. `[P1]` LCP element not lazy-loaded. `fetchpriority="high"`, `<link rel="preload" as="image">`.
51. `[P1]` INP diagnosed via Long Animation Frames API in RUM — capture `scripts[].invoker` for frames over 50ms.
52. `[P1]` Input delay under 50ms, presentation delay under 100ms. Break long tasks with `scheduler.yield()`.
53. `[P1]` CLS: explicit width/height or aspect-ratio on 100% of images and iframes; `font-display: swap` + font preload; reserved min-height for ads/embeds/cookie banner.
54. `[P1]` Third-party JS ≤150KB compressed total, no single third party blocking main thread over 250ms.
55. `[P1]` AVIF or WebP with srcset + sizes. No image over 2× its rendered CSS dimension.
56. `[P2]` Brotli on HTML/CSS/JS, HTTP/2 or /3, `Cache-Control: public, max-age=31536000, immutable` on hashed assets.
57. `[P2]` Render-blocking CSS ≤1 file / ≤50KB critical. Non-critical JS deferred.
58. `[P1]` **[LP]** Location page LCP ≤2.5s on 4G throttle. Local pack clicks are overwhelmingly mobile, and landing experience feeds the 20% behavioral bucket.

## Canonicals, pagination, facets

59. `[P0]` One `rel=canonical` in `<head>`, absolute HTTPS, self-referencing by default.
60. `[P0]` Canonical target returns 200 and is self-canonical. Screaming Frog → "Canonical Is Not Indexable" = 0.
61. `[P1]` Zero pages combining noindex with a cross-canonical.
62. `[P1]` Parameterized URLs canonical to clean URL.
63. `[P1]` Paginated pages self-canonical and indexable, with crawlable links to adjacent pages. Never canonical page 2 to page 1.
64. `[P0]` Facet combinatorics capped — only whitelisted single-facet URLs indexable. 8 facets × 10 values must not produce 100k crawlable URLs.
65. `[P1]` Non-crawlable facets use POST or `<button>`, not `<a href rel="nofollow">` (nofollow doesn't conserve crawl budget).
66. `[P2]` Infinite scroll has paginated URL equivalents with server-rendered pages.

## Hreflang (technical layer — see Engineer 2 for strategy)

67. `[P0]` Every cluster bidirectional. Screaming Frog → Hreflang → "Missing Return Links" = 0.
68. `[P0]` One `x-default` per cluster, never zero, never two.
69. `[P1]` Valid ISO 639-1 + ISO 3166-1 Alpha-2. `en-GB` not `en-UK`.
70. `[P1]` All hreflang URLs absolute, HTTPS, 200, self-canonical.
71. `[P1]` Exactly one delivery method site-wide. Mixing causes partial parsing.

## Edge / server

72. `[P1]` Edge cache hit ratio ≥90% on cacheable HTML. Check `cf-cache-status: HIT`.
73. `[P0]` No IP-based geo-redirect applied to Googlebot — it crawls from US IPs and will index the wrong locale.
74. `[P1]` `Vary: User-Agent` only if dynamic serving is in use.
75. `[P1]` No 5xx spike correlated with Googlebot bursts. Chart requests/hour against 5xx rate.
76. `[P2]` Rate limiting returns 429 + `Retry-After`, not 403.

## On-page

77. `[P0]` Title unique, 50–60 chars / under ~580px. Screaming Frog "Over 561 Pixels" and "Duplicate" both 0.
78. `[P1]` Primary keyword in first 40 chars. **[LP]** City in the title of every location/service-area page.
79. `[P1]` Google title-rewrite rate under 20% on money pages. Pull top 100 GSC queries, diff rendered SERP title vs `<title>`.
80. `[P1]` Meta description unique, 120–155 chars, contains the query verbatim.
81. `[P0]` Exactly one non-empty `<h1>`, distinct from title.
82. `[P1]` No skipped heading levels. HeadingsMap or Screaming Frog custom extraction.
83. `[P0]` Keyword-to-URL map exists as a spreadsheet. One primary keyword owns exactly one URL.
84. `[P0]` Cannibalization detection: GSC → filter by query → if 2+ URLs take impressions for the same query with position variance over 5 across weeks, that's an event. Consolidate or differentiate.
85. `[P1]` Second pass in Ahrefs → Organic Keywords → "Multiple URLs ranking," or Semrush Position Tracking → Cannibalization. Target 0 for commercial head terms.
86. `[P1]` URLs lowercase, hyphenated, ≤5 segments, ≤75 chars, no dates, no IDs. **[LP]** Pick `/service/city/` or `/city/service/` and never both.
87. `[P0]` Every money page has ≥3 in-content internal links from related pages. Screaming Frog → Inlinks filtered to Link Position = Content.
88. `[P1]` No money page gets over 60% of internal anchors as one identical exact-match phrase.
89. `[P1]` Zero "click here" / "read more" / raw-URL anchors on content links.
90. `[P1]` Homepage links to top 10 revenue pages in body or nav, not just footer.
91. `[P1]` HTML breadcrumbs on all pages below home, matching URL hierarchy and `BreadcrumbList` schema.
92. `[P1]` Descriptive alt under 125 chars on meaningful images; `alt=""` on decorative.
93. `[P2]` Descriptive hyphenated filenames. **[LP]** Same originals uploaded to GBP.
94. `[P1]` Above the fold on mobile (first 600px): H1, one-sentence direct answer, primary CTA. No interstitial, no consent wall over content.
95. `[P0]` **[LP]** NAP as crawlable HTML text — not an image — in the footer sitewide and in the body of every location page, byte-identical to GBP.
96. `[P1]` **[LP]** Embedded Google Map iframe using the actual place embed URL, plus `tel:` link on mobile.
97. `[P1]` **[LP]** Location pages ≥60% unique body text. Measure with Siteliner or a shingle-similarity script.

## Content

98. `[P1]` Topical map exists — every subtopic mapped to a URL or explicitly deferred. Cluster by SERP overlap (≥3 shared top-10 URLs = same cluster).
99. `[P1]` Each cluster: one pillar + ≥6 supporting pages, bidirectionally linked.
100. `[P0]` Intent match verified per keyword — scrape the live top 10, confirm dominant page type. A product page won't rank where 8/10 results are guides.
101. `[P1]` Quarterly decay audit: GSC last 3 months vs same period prior year, flag URLs with clicks down ≥20% and impressions flat.
102. `[P1]` Refresh means substantive change. Changing only `dateModified` is detectable and ineffective.
103. `[P1]` Information gain: every page has ≥1 element absent from the current top 10 — original data, first-party results, proprietary pricing, original photography, a calculator.
104. `[P0]` Every content page names a real author linked to an author page with bio, credentials, and `sameAs` to LinkedIn plus one authoritative external profile.
105. `[P1]` About, Contact, Editorial Policy pages exist, indexable, footer-linked. Contact carries physical address and phone. **[LP]** This is also a citation surface.
106. `[P1]` YMYL content carries a named reviewer with verifiable credential and a rendered "Reviewed by / on [date]" line.
107. `[P1]` `datePublished` / `dateModified` in schema match visible dates and true edit history.
108. `[P1]` Featured snippet targeting: direct answer in the first 300 words as a 40–60 word paragraph, or a 5–8 item list, or a table — matching the incumbent's format.
109. `[P1]` Each PAA question appears verbatim as an H2/H3 with a concise answer directly beneath.
110. `[P0]` FAQ content kept for users and LLM extraction, but stop expecting rich results — Google removed them May 7 2026.
111. `[P1]` Prune or consolidate URLs with 0 clicks and under 10 impressions over 12 months.
112. `[P1]` No scaled content without editorial review — a direct target of the March 2026 spam update. Every URL has a named human editor in the CMS.
113. `[P2]` Word count vs top-10 median is a diagnostic for coverage gaps, not a target. Don't pad.
114. `[P1]` **[LP]** Every service-area page carries real local proof: named projects, neighborhoods, customer quotes, jurisdiction licence numbers, local photography.

## Off-page

115. `[P1]` Net-new referring domains per month ≥ median of the top 3 organic competitors. Ahrefs → Referring Domains → Compare.
116. `[P1]` Flag any month where new RDs exceed 3× the trailing 6-month average without a matching PR event.
117. `[P0]` Anchor profile: branded + naked URL + generic ≥60% of external anchors; exact-match commercial ≤5%. Over 10% exact-match on a commercial term is the most common manual-action trigger.
118. `[P1]` Toxic audit: Ahrefs RDs filtered to DR under 10 + traffic 0, plus Semrush toxicity over 60. Review manually — most low-DR links are inert, not harmful.
119. `[P1]` Disavow only where there's an actual manual action or documented negative SEO. Unnecessary disavows cause real loss.
120. `[P1]` Broken backlink reclamation: Ahrefs → Best by Links → filter 404 → 301 each. Zero URLs with ≥3 RDs returning 404.
121. `[P1]` Unlinked mention capture: Ahrefs Content Explorer `"brand" -site:yourdomain.com`, DR ≥30, last 12 months. Expect 10–20% conversion.
122. `[P1]` ≥70% of new links are in-content editorial, not footer/sidebar/author-bio.
123. `[P1]` Link gap: Ahrefs Link Intersect against 3 competitors, filtered to domains linking to ≥2 of them but not you.
124. `[P2]` Dofollow/nofollow between 60/40 and 85/15. A 99% dofollow profile is unnatural.
125. `[P1]` Digital PR tracked in a CRM with open/reply/placement rates. Target ≥5% placement. Every campaign has a data asset as the hook.
126. `[P1]` **[LP]** ≥10 links from domains whose own primary geographic relevance is the target city.

## Schema

127. `[P0]` Every templated page passes Rich Results Test with 0 errors, 0 required-field warnings. Test the live URL, not pasted code.
128. `[P0]` Also passes validator.schema.org with 0 errors — catches vocabulary errors Google's tool ignores.
129. `[P0]` JSON-LD only. Remove legacy microdata/RDFa duplicating the same entities.
130. `[P0]` Schema present in the **rendered** HTML. GTM-injected schema is render-dependent and fragile.
131. `[P0]` GSC → Enhancements: every reported type shows 0 errors.
132. `[P0]` **[LP]** `LocalBusiness` on homepage and every location page, using the most specific subtype (`Plumber`, `Dentist`, `RealEstateAgent`), not generic `LocalBusiness`.
133. `[P0]` `@id` graph: one `Organization` node with stable `@id` (`https://domain.com/#organization`), referenced by `publisher`/`provider`/`parentOrganization` rather than re-declared. Same for `WebSite` and `WebPage`.
134. `[P1]` Correct nesting: `Article.author` → `Person` node with `@id` and `sameAs` array.
135. `[P1]` `Organization.sameAs` covers every owned profile. **[LP]** Include the Google Maps CID URL.
136. `[P1]` `Organization` includes `logo` (min 112×112 square on an indexable URL), `contactPoint`, `foundingDate`.
137. `[P1]` `BreadcrumbList` matches visible breadcrumb exactly, positions sequential from 1.
138. `[P0]` Deprecated types purged: `HowTo` (2023), `FAQPage` where it exists only for rich results (May 2026), and the June 12 2025 removals — Book Actions, Course Info, ClaimReview, EstimatedSalary, LearningVideo, SpecialAnnouncement, VehicleListing. Plus `PracticeProblem` (Jan 2026).
139. `[P0]` `Product` includes `returnPolicyCountry` with a valid ISO 3166 code — now required.
140. `[P0]` `AggregateRating` / `Review` only where reviews are visibly rendered on the same page and are genuine first-party reviews. Self-serving markup on your own homepage is a policy violation.
141. `[P1]` `Article`/`NewsArticle`: `headline` ≤110 chars, `datePublished`, `dateModified`, `author` Person `@id`, `publisher` Organization `@id`, `image` ≥1200px wide in 16:9, 4:3, 1:1.
142. `[P1]` `VideoObject`: `name`, `description`, `thumbnailUrl`, `uploadDate`, `duration` in ISO 8601, `contentUrl`.
143. `[P2]` No schema value that isn't findable in the rendered text — the most common cause of silent rich-result suppression.
