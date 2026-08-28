# ENGINEER 5 — Measurement and Infrastructure

## Google Search Console

518. `[P0]` Domain property verified by DNS TXT. A URL-prefix-only setup silently drops subdomain data.
519. `[P0]` Separate URL-prefix property per subdomain: `www.`, `blog.`, `shop.`, `careers.`, plus any headless/JS app subdomain. Each gets its own export and row quotas.
520. `[P1]` Separate property per language/market directory and per location hub. Domain-property regex filters work in the UI but not for the 1,000-row export ceiling.
521. `[P0]` **BigQuery bulk export enabled.** Grant `service-<PROJECT_NUMBER>@gcp-sa-searchconsole.iam.gserviceaccount.com` both `roles/bigquery.jobUser` and `roles/bigquery.dataEditor`. Confirm three tables land: `searchdata_site_impression`, `searchdata_url_impression`, `ExportLog`.
522. `[P0]` **There is no backfill.** Enable it the day you take the account. The 16-month window is the only history you'll ever have for pre-export dates — snapshot all 16 months via API on day one as `gsc_legacy_*`.
523. `[P1]` Dataset location (US/EU) set correctly at creation — changing it later requires deleting and re-creating, which resets history.
524. `[P1]` Scheduled query over `ExportLog` alerting on any date gap in the last 7 days. Google skips days silently.
525. `[P0]` `is_anonymized_query = TRUE` handled explicitly — typically 30–60% of impressions on small sites. Exclude from query analysis, include in totals. Never sum query-level clicks and call it site clicks.
526. `[P0]` **Position math is impression-weighted, not `AVG()`.** `sum_position` is the sum of (position − 1). Correct: `SUM(sum_position)/SUM(impressions) + 1`. A plain `AVG(position)` is wrong by several positions on any real dataset.
527. `[P0]` Never average positions across country × device × intent. Segment first, then average. Mobile-in-market rank 3 blended with desktop-out-of-market rank 40 gives a meaningless 21.
528. `[P0]` `is_branded` classifier column in BQ: regex over brand tokens, misspellings, brand+geo, brand+"reviews"/"hours"/"phone". Every dashboard has a brand/non-brand toggle. **Blended organic reporting is the most common way SEO ROI gets faked.**
529. `[P1]` Search Analytics API: `rowLimit` max 25,000/request, paginate on `startRow`. Quota 1,200 QPM/property, 30M QPD. More dimensions = more truncation — run separate pulls per dimension set.
530. `[P1]` `dataState`: `FINAL` for reporting tables, `ALL` for freshness monitoring. Mixing them produces fake declines on the last 3 days.
531. `[P1]` Hourly data: dimension `HOUR` with `dataState=HOURLY_ALL`, trailing 10 days only. Use for same-day deploy/outage/migration blast-radius checks, nothing else.
532. `[P0]` Weekly cannibalization query in BQ: per non-brand query over 28 days, count distinct URLs with ≥10 impressions. Flag where 2+ URLs each hold over 20% of query impressions, or the top-clicked URL flipped ≥2 times in 90 days. Output sorted by impressions-at-risk.
533. `[P1]` Indexing API only for `JobPosting` and `BroadcastEvent`. It does nothing for service or location pages regardless of what vendors claim.
534. `[P1]` URL Inspection API batch on the top 200 revenue URLs weekly (quota 2,000/day, 600/min). Store `coverageState`, `indexingState`, `lastCrawlTime`, `googleCanonical` vs `userCanonical` — canonical mismatch is the highest-yield field.
535. `[P1]` **Generative AI performance report (from June 3 2026) tracked as a separate series.** Impressions only, for AI Overviews + AI Mode + Discover AI, by page/country/device/date. No clicks, no CTR, no queries. Don't merge into web-search impressions — the mixed series is uninterpretable, and you can't derive CTR from it.
536. `[P0]` **GSC contains zero Maps/local-pack data.** Local pack impressions, calls and direction requests come only from the GBP Performance API. Anyone reporting "local pack performance" from GSC is guessing.
537. `[P1]` Annotate the September 2025 `&num=100` removal on every long-range chart. Impressions dropped and average position "improved" across nearly all sites because scraper-driven page-2-to-10 impressions vanished. YoY comparisons crossing that date are invalid.

## GA4

538. `[P0]` One canonical conversion event, `generate_lead`, with parameters — not twelve event names. Params: `lead_type` (form|call|chat|directions|booking|whatsapp), `location_id`, `service`, `form_id`, `value`, registered as event-scoped custom dimensions.
539. `[P0]` Supporting events verified in DebugView: `form_start`, `form_submit`, `form_error` (with `error_field`), `call_click` (delegated listener so it survives DOM re-renders), `directions_click`, `booking_start`, `booking_complete`, `chat_open`.
540. `[P0]` Key events set for `generate_lead`, `booking_complete`, qualified `call_completed` **only.** Marking `form_start` or `scroll` as key events poisons every attribution report.
541. `[P0]` Data retention 14 months (standard-property max) with "Reset user data on new activity" ON. Default is 2 months.
542. `[P0]` BigQuery export linked, **both** Daily and Streaming. Standard properties stop the daily export for the day above ~1M events — streaming keeps flowing, so build reconciliation on `events_intraday_*`.
543. `[P0]` Unwanted referrals configured: payment (`stripe.com`, `paypal.com`), booking (`calendly.com`, `acuityscheduling.com`), your own sGTM subdomain, auth providers. Self-referrals inflate Direct and destroy session attribution.
544. `[P0]` Cross-domain measurement for every domain in the funnel. Verify the `_gl` linker parameter appears in the destination URL and session_id persists.
545. `[P0]` **[LP]** GBP website link UTM-tagged with `utm_medium=organic` (keeps it in Organic Search rather than moving it to Referral) and `utm_campaign=gbp_profile`. Tag the appointment link, menu link, and each Post separately. **This is the only clean way to size how much revenue the map pack actually delivers.**
546. `[P1]` Validate by an actual click from a mobile Maps result — some Google surfaces strip parameters. Test, don't assume.
547. `[P0]` Consent Mode v2 in **Advanced** mode for EEA/UK: default all four signals denied with `wait_for_update:500` before any tag fires, then update on choice. Basic mode blocks tags entirely and forfeits behavioral and conversion modeling.
548. `[P0]` Verify in three places: GTM Preview → Consent tab shows all four signals; Tag Assistant shows cookieless pings pre-consent; DebugView shows events arriving with `gcs` flags.
549. `[P1]` sGTM on Cloud Run with a custom domain on the same eTLD+1 (`sgtm.example.com`) so cookies are first-party and not ITP-capped. Min instances ≥2 to avoid cold-start data loss. Lighter alternative: Google Tag Gateway / first-party mode via CDN path rewrite.
550. `[P1]` Compare `session_start` counts client-side vs server-side for a week. Over 5% gap means the client is misconfigured, not that "server-side recovers more data."
551. `[P0]` **Custom AI channel group needed** — GA4's native "AI Assistant" channel (launched May 13 2026, keyed on medium `ai-assistant`) covers only ChatGPT, Gemini, Deepseek, Copilot and Grok. **Claude and Perplexity are not included.**
552. `[P0]` Match these hostnames: `chatgpt.com`, `chat.openai.com`, `perplexity.ai`, `www.perplexity.ai`, `gemini.google.com`, `copilot.microsoft.com`, `claude.ai`, `grok.com`, `x.ai`, `deepseek.com`, `meta.ai`, `you.com`, `poe.com`, `mistral.ai`. Also match `utm_source=chatgpt.com` regardless of medium. Order the channel **above** Referral.
553. `[P0]` **AI Overviews and AI Mode clicks arrive as `google / organic` and are not separable in GA4.** Anyone reporting "AI Overview sessions" in GA4 is reporting fiction. Impressions-only visibility comes from GSC.
554. `[P1]` Dark-traffic estimation, documented and repeatable: (a) isolate direct sessions where the landing page isn't the homepage and the user is new, (b) subtract known non-dark direct (in-app browsers by UA, email clients, offline campaigns), (c) trend the residual against GSC AI impressions and branded search, (d) ground-truth with a required "How did you hear about us?" field and reconcile monthly. **Report as a range, never a point estimate, always labeled "estimated."**
555. `[P1]` Internal traffic filter set to **Active**, not Testing. Default is Testing and filters nothing.
556. `[P2]` Pick last-click or DDA for board reporting and stick to it. Mixing them across slides is how a channel gets both credited and defunded in the same deck.

## Rank and visibility tracking

557. `[P0]` Desktop and mobile tracked separately. For local intent, mobile is the decision-grade series.
558. `[P0]` Geo set at city or ZIP granularity, not country. City- and ZIP-level results diverge by 5–15 positions on local-intent terms.
559. `[P1]` Spot-verify geo targeting independently: DevTools → Sensors → Location override, incognito, compare against the tool's SERP. Trackers drift.
560. `[P1]` Post-`&num=100`: positions 1–20 reliable and cheap, 21–100 need pagination and are noisier. Track top 20 as the KPI, treat deeper data as directional.
561. `[P0]` **[LP]** Local pack tracked with a geo-grid tool, never a single-point tracker.
562. `[P0]` **[LP]** Grid geometry documented and **frozen**. Baselines: 2mi urban, 5mi suburban, 10mi rural. Spacing = `(2 × radius) / (n − 1)`. Never change grid size or radius mid-programme — every historical comparison breaks.
563. `[P1]` **[LP]** By type: single-location urban 7×7 @ 1–2mi; SAB 13×13 @ 5–10mi; multi-location one grid per location at identical geometry.
564. `[P1]` **[LP]** Fixed weekly cadence at a fixed time of day. Map results shift intraday — varying scan time injects noise you'll mistake for movement.
565. `[P0]` **[LP]** Report ARP, ATRP and SoLV — never just one. ATRP and SoLV are the KPIs.
566. `[P1]` **[LP]** Competitor grids at identical geometry for the top 3 rivals so SoLV is relative share, not an absolute that drifts with volatility.
567. `[P0]` **[LP]** Pre/post grid snapshot around **every** GBP change. Without a before-snapshot you can't attribute a rank move to your own action.
568. `[P1]` **[LP]** AI citation share with the same geo-grid logic where supported — Local Falcon's SAIV across ChatGPT, Gemini, AI Overviews, AI Mode and Grok, per grid point.
569. `[P2]` Prompt set fixed and versioned (30–60 prompts: service + geo + near-me + comparison + "best X in Y"). Changing prompts mid-quarter invalidates the trend.

## Call tracking without breaking NAP

570. `[P0]` **[LP]** DNI is JavaScript number-swap only. It rewrites rendered text and `href` client-side; server-rendered HTML keeps the real number, so Googlebot sees consistent NAP. **Verify with `view-source:`, not DevTools Elements.**
571. `[P0]` **[LP]** `LocalBusiness` JSON-LD `telephone` contains the **real** number, never the DNI pool number.
572. `[P0]` **[LP]** Footer and contact-page NAP excluded from the DNI swap selector. Swap only the header CTA and inline body CTAs.
573. `[P1]` **[LP]** GBP number strategy chosen deliberately with the risk stated. The established approach is tracking number primary + real number in the additional field. Suspension reports exist for this in tightened-enforcement verticals (legal, medical, locksmith, garage door). For those: leave the real number primary and measure via the Performance API `CALL_CLICKS` metric.
574. `[P0]` **[LP]** Zero tracking numbers in citations, aggregators, directories, Apple Business, Bing Places or Facebook. Real number only.
575. `[P1]` Tracking numbers use the local area code, never toll-free — toll-free weakens the local signal and depresses answer rates.
576. `[P1]` DNI pool ≥1.5× peak concurrent sessions, session timeout matching your consideration window (30 min minimum, 24h for high-consideration). Undersized pools recycle numbers and cross-attribute leads.
577. `[P0]` Call platform → GA4 passing `call_duration`, `first_time_caller`, `source`, `keyword`, `location_id`. Server-side via Measurement Protocol from the platform's webhook, preferred over client-side.
578. `[P0]` **Qualified-call threshold derived from your own data**, not a default: pull the duration distribution of calls your team marked as genuine leads, set at the 10th percentile (commonly 60–90s). Only calls over the threshold count as key events.
579. `[P1]` Recording announcement where two-party consent applies (CA, FL, PA, WA, IL, MD, MA, MT, NH, CT, NV, OR, DE, all EU). Retention documented, payment-data recordings purged.
580. `[P1]` Call scoring validated: manually score 50 calls/month against the automated tag. Below 85% agreement, auto-scores don't go in reports.
581. `[P0]` Every call and form capture stamps `gclid`, `gbraid`, `wbraid`, `msclkid`, GA4 `client_id`, `session_id`, landing page, referrer, first-touch UTM set (90-day cookie), last-touch UTM set.
582. `[P0]` Offline conversion import: Google Ads OCI for gclid-stamped closed-won; GA4 Measurement Protocol for short cycles — **note `timestamp_micros` backdating is limited to 72 hours**, so anything with a longer sales cycle needs BigQuery-side joins or MP silently drops it.

## CRO

583. `[P0]` ≤4 required fields on every lead form (name, phone, service, ZIP). Remove company, fax, employee count, strict phone regex, address on a first-touch form.
584. `[P0]` No reCAPTCHA v2 checkbox or image challenge on a lead form — image challenges cost 10–30% of mobile completions. Use v3 at threshold 0.5 or Cloudflare Turnstile.
585. `[P0]` Field-level abandonment tracked. The single most-failed field is nearly always the fix.
586. `[P1]` Page CVR = key events ÷ sessions **where that page was the landing page**, not ÷ total pageviews. Reported per template and per device.
587. `[P1]` **[LP]** Benchmarks from your own 90-day baseline, with external ranges as sanity checks: site-wide local lead-gen 2–5%, high-intent service page 8–15%, **GBP-sourced landing traffic 15–40%.** A GBP-sourced page converting under 10% has a page problem, not a traffic problem.
588. `[P0]` Microsoft Clarity installed (free, unsampled, native GA4 integration), firing after analytics consent. Review rage-click, dead-click, quick-back and excessive-scroll on the top 5 pages monthly.
589. `[P1]` Session recordings filtered to sessions that reached a form and didn't submit. Watching random recordings is theatre.
590. `[P0]` A/B tests server-side or at the edge on the same URL. If separate URLs are unavoidable: canonical variants to control, noindex the variants, 302 never 301, remove within 30 days, never branch on user-agent.
591. `[P1]` ≥200 conversions per variant for a detectable 15% lift. Below that, run qualitative research instead of a test that will produce a false positive.
592. `[P0]` Mobile path: `tel:` CTA above the fold, sticky call bar on scroll, tap targets ≥48×48px, `inputmode="tel"`/`autocomplete="tel"`, no interstitial over the CTA, form reachable in ≤2 thumb scrolls.
593. `[P1]` Mobile-vs-desktop CVR gap over 40% is a UX defect, not an intent difference. Fix it before buying more traffic.
594. `[P2]` Click-to-call latency over 3s (usually a redirect chain or slow DNI script) leaks calls invisibly.

## Pipelines

595. `[P0]` Orchestration as code: Cloud Scheduler → Cloud Run job or Composer. Land raw API JSON in GCS, load to BQ `raw_*`, model with dbt. Never transform in the extraction script.
596. `[P0]` All loads idempotent — `MERGE` upsert keyed on `(date, dimension_hash)`. Append-only pipelines fail silently and permanently.
597. `[P0]` **[LP]** GBP Performance API pulling `multiDailyMetricsTimeSeries` daily for all locations: `BUSINESS_IMPRESSIONS_DESKTOP_MAPS`, `_DESKTOP_SEARCH`, `_MOBILE_MAPS`, `_MOBILE_SEARCH`, `CALL_CLICKS`, `WEBSITE_CLICKS`, `BUSINESS_DIRECTION_REQUESTS`, `BUSINESS_CONVERSATIONS`, `BUSINESS_BOOKINGS`, `BUSINESS_FOOD_ORDERS`, `BUSINESS_FOOD_MENU_CLICKS`. Mobile-Maps impressions are your closest proxy for map-pack exposure.
598. `[P0]` **[LP]** `searchkeywords.impressions.monthly` — handle the union type. Each row returns either `value` (actual) or `threshold` (actual is *below* this). Store an `is_threshold` boolean. **Treating a threshold as a value inflates low-volume keyword totals by 3–10×.** Page size max 100, paginate on `nextPageToken`.
599. `[P0]` **[LP]** Archive GBP metrics daily. The UI window is short and nothing you don't pull is recoverable.
600. `[P0]` **No pipeline built on GBP call history or messaging APIs — both retired July 2024.** Q&A API also deprecated. Check `developers.google.com/my-business/content/sunset-dates` before building against any GBP endpoint.
601. `[P1]` Ahrefs and Semrush pulls budgeted against credit consumption, cached in BQ, scheduled **weekly**. Daily third-party pulls burn credits for noise. Rank data daily only for the tracked money set.
602. `[P1]` CDN logs (Cloudflare Logpush / Fastly / CloudFront) → GCS → BQ external table partitioned by date.
603. `[P0]` Bot verification in the log pipeline via reverse DNS + forward-confirm, or Google's published `googlebot.json` / `special-crawlers.json` ranges. **Unverified UA strings are ~40% spoofed and will wreck your crawl-budget analysis.**
604. `[P1]` Crawl segmented by directory × status code × crawler identity, tracking `Googlebot`, `Googlebot-Image`, `Google-Extended`, `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `PerplexityBot`, `Bingbot` separately. AI crawler coverage of your location and service pages is now a reportable metric.
605. `[P0]` Anomaly detection uses rolling median + MAD, not WoW percentages: 28-day rolling median and MAD per segment, alert when |modified z-score| > 3.5 for **2 consecutive days.** Single-day WoW alerting produces noise nobody reads.
606. `[P1]` Forecasting via `ARIMA_PLUS` with `holiday_region` on daily clicks/leads per segment. Publish the 80% prediction interval, retrain monthly, use for target-setting only — never as a causality claim.
607. `[P0]` Looker Studio connects to **BigQuery**, not the native GSC/GA4 connectors. Native connectors re-query the API on every render, hit row caps, sample, and time out.
608. `[P1]` One dashboard page per audience: Executive (leads, CPL, closed revenue, SoLV), Channel, Location/Market, Technical. One dashboard serving everyone serves no one.
609. `[P0]` **Annotation table in BQ** (`date`, `type`, `description`, `owner`) capturing every deploy, GBP edit, tracking change and confirmed Google update, joined into every dashboard. Without it, every anomaly investigation restarts from zero.

## Attribution

610. `[P0]` GA4 attribution settings reviewed — reporting model and acquisition lookback window. Use 90 days for considered local services (legal, medical, home renovation). The 30-day default truncates real local sales cycles.
611. `[P0]` **State the multi-touch reality in reporting.** The typical local path is AI/social discovery → branded search → map pack → call. Last-click credits the map pack for demand created elsewhere. Present first-touch, last-touch and linear side by side as a **range**, computed in BQ.
612. `[P1]` Assisted-conversion analysis from the GA4 BQ export: ordered channel sequence per converting user. Report channels appearing in ≥1 converting path but never last.
613. `[P0]` CRM lead-source stamping on record creation: `gclid`, `gbraid`, `wbraid`, `msclkid`, `fbclid`, all five UTMs, `ga_client_id`, `ga_session_id`, `landing_page`, `referrer`, `first_touch_source`, `last_touch_source`, `gbp_flag`. **First-touch fields are write-once, enforced at the CRM field level, not in the form.**
614. `[P0]` Nightly closed-loop export: CRM won/lost + revenue + close date → BQ, joined to GA4 sessions on `ga_client_id`. Revenue by channel × landing page × location × month. **This table is the only honest ROI source.**
615. `[P0]` True ROI: `(organic-sourced closed revenue × gross margin − fully-loaded SEO cost) / fully-loaded SEO cost`. Fully-loaded includes agency fees, content production, dev hours and tooling.
616. `[P0]` **[LP]** Brand and non-brand ROI reported separately with the incrementality caveat stated: branded organic revenue is largely not incremental to SEO. Non-brand organic + map-pack-sourced revenue is the defensible number.
617. `[P1]` **[LP]** GBP-sourced revenue isolated end to end: UTM'd GBP link → session → CRM lead → closed revenue. **This is the number that justifies map-pack investment.** Without it, local SEO gets defended on rankings alone.
618. `[P1]` **[LP]** Model direction requests and profile calls with a validated close rate from a quarterly survey or POS matching. State the assumption on the slide.
619. `[P1]` "How did you hear about us?" required on every form, divergence from modeled attribution tracked monthly. A widening gap is the earliest signal tracking has broken.

## Monitoring

620. `[P0]` 1-minute uptime checks on homepage, top 3 money pages, one location page, and the form-submit endpoint — each with a **keyword assertion** on a string that only renders when the CMS/DB is healthy. A 200 from a broken template is the failure mode that costs the most.
621. `[P0]` Daily robots.txt fetch + diff with alert on any change.
622. `[P0]` Daily meta-robots / `X-Robots-Tag` assertion crawl across a fixed URL list. Alert on any noindex appearing on an indexable URL.
623. `[P0]` Daily URL Inspection API over the top 200. Alert on `coverageState` change, canonical mismatch, or `lastCrawlTime` older than 30 days.
624. `[P0]` Alert if submitted-vs-indexed falls below 80% for any segmented sitemap, or a sitemap returns non-200.
625. `[P0]` **[LP]** Map-pack alert: SoLV drops over 10 points WoW, **or** ATRP worsens by ≥3, **or** any grid point falls out of the top 3 after 4 consecutive scans in it.
626. `[P0]` **[LP]** **GBP suspension alert — the highest-value alert in local SEO.** Poll the Business Information API `locations.get` daily; alert immediately if `metadata.hasVoiceOfMerchant` flips false or `openInfo.status` changes. **Voice of Merchant loss precedes visible ranking collapse.**
627. `[P0]` **[LP]** Daily GBP field diff on `title`, `categories` (primary + secondary, ordered), `phoneNumbers`, `websiteUri`, `regularHours`, `serviceArea`, `storefrontAddress`, `attributes`. Catches Google-applied and third-party "suggested" edits — a common silent cause of ranking drops.
628. `[P0]` **[LP]** Daily review monitor alerting on: zero new reviews in 14 days; ≥3 in 24h (attack or purchase pattern); average rating drop ≥0.2 in 7 days; **any review count decrease** (Google filtering or removal).
629. `[P1]` **[LP]** Response rate and median time-to-respond tracked weekly, target under 24h.
630. `[P0]` **[LP]** Nightly headless render of one URL per template, extract JSON-LD, assert required properties. For `LocalBusiness`: `@type`, `name`, full `address`, `telephone`, `geo`, `openingHoursSpecification`, `url`, `priceRange`, `image`. Cross-check against GSC Enhancements for a drop in valid items.
631. `[P1]` Structured data validated on deploy — a JSON-LD assertion test in CI blocks the release.
632. `[P0]` CWV regression alert on **field** data: CrUX History API, 28-day rolling p75 per URL group, weekly. Alert when LCP over 2.5s, INP over 200ms, or CLS over 0.1 for two consecutive periods. **FID was removed from CrUX in September 2024 and ECT was retired January 2025 in favor of RTT** — update any dashboard still charting them.
633. `[P1]` RUM as the early warning — `web-vitals` v5 attribution build sending LCP element selector, INP target selector and CLS largest-shift source to GA4 with `page_group` and `device`. Field CrUX lags 28 days; RUM shows the regression the day it ships.
634. `[P1]` Lighthouse CI with a performance budget that fails the build. Lab as a gate, field as the KPI.
635. `[P1]` **[LP]** Monthly NAP/citation consistency scan alerting on any new mismatch across the top 30 aggregators and directories.
636. `[P1]` Daily tracking-integrity check: yesterday's `generate_lead`, `call_click` and `session_start` counts each within 3 MAD of their 28-day rolling median. Broken tags are usually discovered a month late, at the monthly report.
637. `[P1]` Weekly SSL expiry, DNS record diff, redirect-chain check.
638. `[P0]` **Every alert has a named owner, a severity and a linked runbook.** Any alert firing more than twice a week without producing an action gets retuned or deleted. Alert fatigue kills monitoring faster than missing coverage.
639. `[P2]` Quarterly measurement audit: GSC properties, GA4 key events, consent signals, DNI swap integrity, GBP API scopes and OAuth token validity, BQ export continuity. Tokens expire and nobody notices until the dashboard is three weeks stale.
