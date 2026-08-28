# ENGINEER 4 — Non-Google Surfaces

For a local service business: ASO and marketplace sections are skippable. **Reddit, YouTube, Yelp, Apple Business and Bing Places are the working set.**

## Reddit — highest-leverage non-Google surface

425. `[P0]` **[AI]** Reddit appears in ~37% of Google SERPs and is the #1 most-cited domain in ChatGPT and Perplexity. Community platforms account for 52.5% of all AI citations. Google licensed Reddit's corpus in 2024 for Gemini training.
426. `[P0]` Ranking mechanics: **comment count and threading outweigh upvotes; downvotes are weighted heavily; the critical window is the first 6–10 hours.** Check performance in that window, not at 24 hours.
427. `[P0]` Find your subreddits by method: `site:reddit.com "[your service]" "[your city]"` and `site:reddit.com "best [service] [city]"`. The threads that already rank are the ones AI models are reading.
428. `[P0]` Account bar before any brand participation: 90+ days age, 500+ comment karma, majority of activity unrelated to your business. Low-karma new accounts get downvoted, which is heavily weighted.
429. `[P1]` Direct self-promotion violates most subreddit rules. The verified play: **answer the question fully in the comment itself with no link** — models cite the comment text, not the link.
430. `[P1]` Monitor branded and category mentions weekly. An unanswered negative thread will be recited by ChatGPT for months.
431. `[P1]` Never manipulate votes — detected manipulation gets the domain shadowbanned sitewide, permanently removing you from the highest-value AI citation source.

## YouTube and video

432. `[P0]` Title ≤100 chars, payload keyword inside the first 60 (search and mobile truncate there).
433. `[P0]` Description ≤5,000 chars. First 150–160 show above the fold and are what Google's video snippet lifts. Primary keyword in the first sentence, verbatim.
434. `[P1]` Tags: 500 chars total across all tags combined, not per tag. YouTube's own guidance says tags play "a minimal role." Misspelling capture only — don't spend time here.
435. `[P0]` **Chapters valid or all chapters die silently:** first timestamp exactly `00:00`, ≥3 timestamps, ascending, each chapter ≥10 seconds. Verify on the live watch page — the progress bar must show breaks. Chapters are what Google lifts as "Key moments" in web SERPs.
436. `[P0]` Uploaded SRT/VTT captions, not auto-generated. Studio → Subtitles must read "Published" as a user-uploaded file. Auto-captions mistranscribe brand and location names.
437. `[P0]` Thumbnail CTR: below 2% = broken, 4–5% = median, 8%+ = strong. File 1280×720, 16:9, under 2MB. Check against your own channel median, not a global number.
438. `[P0]` APV above 50% for videos under 5 minutes, above 35% for 10+ minutes. The 30-second drop cliff on the retention graph is your hook failure point.
439. `[P1]` YouTube ranks for time-on-platform, not time-on-video. Check whether each video ends in a next-video path or a dead stop.
440. `[P1]` End screens on every video over 25 seconds, 5–20s duration, max 4 elements. Element CTR below 2% = wrong next-video choice.
441. `[P1]` One playlist per keyword cluster, playlist title and description optimized. Playlists rank independently in YouTube search *and* Google.
442. `[P1]` Diagnose per video by traffic source. Over 30% from YouTube search = a search asset, optimize title and description. Over 60% Suggested = a discovery asset, optimize thumbnail and retention. Fixing the wrong one wastes the effort.
443. `[P1]` **[AI]** Republish the transcript as text on your own matching service page with `VideoObject` schema. The YouTube transcript isn't on your domain.
444. `[P0]` **[LP]** Location tag set on every video to the service-area city. Weak alone, but one of the few explicit local signals YouTube accepts.
445. `[P0]` Google video indexing: video must be the primary content of its page, not hidden behind tabs or lazy-load-on-click. GSC → Video indexing report; "Video outside the viewport" and "Video is too small" are the top exclusion reasons.
446. `[P0]` `VideoObject` required: `name`, `description`, `thumbnailUrl`, `uploadDate`. Effectively required for rich results: `contentUrl` and/or `embedUrl`, `duration` in ISO 8601.
447. `[P1]` Thumbnail spec: min 60×30px (larger preferred), at least 80% of pixels with alpha above 250, accessible to Googlebot, stable URL.
448. `[P1]` Key moments via `Clip` schema (explicit start/end + labels, all languages) or `SeekToAction` (limited to 12 languages). Pick `Clip` outside that list.
449. `[P1]` Video sitemap with `<loc>`, `<video:player_loc>`, `<video:content_loc>`. Track indexing coverage percentage, not submission count.
450. `[P1]` TikTok: keyword in spoken audio, in on-screen text, **and** in the caption. TikTok transcribes audio and OCRs on-screen text into its search index. Caption limit 2,200 chars, front-load the phrase.
451. `[P1]` Instagram Reels: keyword in caption, on-screen text, and audio. First ~55–60 chars carry it (Reels truncation point). Instrument saves, shares, comments and profile taps — depth-of-intent now outweighs likes.

## Instagram, LinkedIn, Pinterest, X

452. `[P0]` **Instagram Name field (30 chars) is the primary search-indexed field** — not the username. Format `Business Name | Service City`. Most businesses waste it on the brand name alone.
453. `[P0]` Username 30 chars, also indexed. Bio 150 chars, semantically indexed — service + city in plain words, not just emoji.
454. `[P0]` Caption 2,200 chars, first ~125 visible. Front-load the keyword phrase in the first line of every post.
455. `[P1]` Manual alt text on every image post. Auto-generated alt is generic and unusable for search.
456. `[P1]` **3–5 specific hashtags, not 30.** The 30-tag era is over; broad tags now dilute. Legacy 30-tag posting is an active negative.
457. `[P0]` **[AI]** Instagram public content is now indexed by Google and Bing and appears in AI Overviews. Confirm "Allow public photos and videos to appear in search engine results" is ON. Check `site:instagram.com/[yourhandle]`.
458. `[P0]` **[LP]** Instagram Business account linked to a verified Facebook Page with address and phone byte-matching GBP. Inconsistency here is a real local-pack citation defect.
459. `[P1]` LinkedIn headline 220 chars, only ~60–70 visible in search results. Front-load service + city — strongest LinkedIn people-search field.
460. `[P1]` LinkedIn About 2,600 chars, ~300 visible. Keyword repetition here is a confirmed people-search ranking input.
461. `[P1]` LinkedIn Company Page: tagline 120 chars, description 2,000 chars, **all 20 Specialties tags used** — that's the company-page keyword field.
462. `[P2]` LinkedIn Experience descriptions 2,000 chars each and indexed — a commonly blank field. Posts 3,000 chars; 1,301–2,500 char posts showed 27% higher engagement across 372k posts.
463. `[P1]` **[AI]** LinkedIn is a top-4 cited domain in Perplexity and #1 in Google AI Mode. A substantive LinkedIn article on your core service topic is a direct citation play.
464. `[P1]` Pinterest: pin title 100 chars (40–60 recommended), description 500 chars (first 50–60 shown), alt text 500 chars. Front-load keywords in all three.
465. `[P2]` Pinterest board name 50 chars, board description 500 chars, both indexed. One board per service cluster.
466. `[P1]` Pinterest Rich Pins enabled and validated through the Rich Pin Validator. Unvalidated = no auto-syncing = dead pins.
467. `[P2]` X: name field 50 chars, bio 160, both indexed by X search and now by Grok. Low priority for local services.

## Directories and review platforms

468. `[P0]` **[LP][AI]** Yelp: every field — 1 primary + up to 2 secondary categories, hours, service area, attributes, Specialties, History, Meet the Business Owner.
469. `[P0]` **[LP]** Yelp NAP byte-identical to GBP, including suite formatting, `St` vs `Street`, and phone format.
470. `[P0]` **Yelp's filter pushes roughly 20–25% of reviews into "not recommended."** Check the count at the bottom of your page — over ~30% means your solicitation method is triggering the filter. Never ask via a direct link, never ask in bulk, never ask from your own venue Wi-Fi.
471. `[P0]` Yelp photo count ≥20, uploaded by the business *and* by customers. Documented Yelp ranking input.
472. `[P1]` Yelp response rate and response time badges are displayed publicly and factor into ranking.
473. `[P1]` **[AI]** Tripadvisor Popularity Ranking = quantity + recency + quality. **Recency is explicitly weighted** — 400 reviews with none in 6 months loses to 120 with 15 last month. Check the date distribution, not the total. Management responses on 100% of ≤3-bubble reviews within 7 days.
474. `[P0]` **[AI]** Review platforms appear in **34.5% of commercial AI Overviews.** Citation share: Gartner Peer Insights 26.0%, G2 23.1%, Capterra 17.8%, Software Advice 12.8%, TrustRadius 8.3% — those five are 88% of all review-platform citations. (B2B/SaaS only.)
475. `[P1]` What AI engines read on those profiles: keyword-rich description matching your own site's language, 100% of feature tags selected, steady recent review flow, name/feature/positioning consistency across platforms. **Honest ceiling: categories with 10% more reviews saw only ~2% more citations, and review volume explains under 2% of citation variance.** Profile completeness and description text matter more than raw count.
476. `[P1]` Review requests continuous, not batched. A single annual batch is detectable and devalued on every platform.
477. `[P1]` **[AI]** Trustpilot claimed and verified with automatic invitation flow (AFS/BCC) connected to the transaction system. TrustScore weights recency on a 12-month decay.
478. `[P1]` **[LP][AI]** Clutch with ≥5 verified interview-based reviews (Clutch verifies by phone — unverified reviews carry near-zero weight). Clutch pages rank for `best [service] [city]` and are read by AI as a ranked list.
479. `[P0]` **[LP]** Industry-directory audit: run your top 3 competitors through Ahrefs → Backlinks, filter for directory domains, extract every vertical directory they're in that you aren't. **Category-relevant citations are what Google's local algorithm weights.**
480. `[P0]` **[LP]** Data aggregator submissions verified: Data Axle, Foursquare, Localeze. These push NAP downstream to hundreds of directories including Apple Maps and Bing.
481. `[P1]` **[LP]** Citation consistency score above 95%. A directory with a wrong phone number is an active suppression signal, not a neutral one. Fix duplicates before building new citations.

## Apple Business and Bing Places

482. `[P0]` **[LP]** **Apple Business Connect, Business Essentials and Business Manager consolidated into "Apple Business," launched April 14 2026, free, 200+ countries.** Existing data auto-migrated. **Verify your listing survived and you still hold admin access — this is the single most-missed check of 2026.**
483. `[P0]` **[LP]** Apple place card fully populated: photos, hours, category, attributes, description, direct-action links. It displays across Apple Maps, Safari, Spotlight, Siri, Mail and Wallet. Every iPhone "near me" query that doesn't go through Google goes here.
484. `[P1]` Showcases and custom actions configured, refreshed at least monthly. A stale Showcase reads as an inactive business.
485. `[P1]` Apple Business location insights reviewed monthly. Compare views→taps against your GBP views→actions rate; a large gap means your Apple card is under-built, not that Apple traffic is low.
486. `[P2]` Apple Maps ads launch US/CA summer 2026 — first paid placements ever. Get the listing to 100% completeness before the auction opens; ad quality will depend on listing data.
487. `[P0]` **[LP][AI]** **Bing Places serves six surfaces from one listing:** Bing Search, Bing Maps, Yahoo Search, Windows Search, Edge suggestions, and **Microsoft Copilot's local answers.** Copilot is why this is P0 in 2026, not a legacy checkbox.
488. `[P0]` Import from GBP with auto-sync set to **daily**, not one-time — one-time imports drift. A verified GBP usually grants instant Bing verification. The import is lossy on categories and attributes; correct manually.
489. `[P1]` Bing Places completeness: primary + secondary categories, services, holiday hours, payment methods, photos (exterior, interior, product, team), description with the primary local keyword.
490. `[P1]` Quarterly freshness check — listings untouched for months are treated by Bing as possibly closed.

## ASO and marketplaces (skip unless applicable)

491. `[P0]` App Store: Name 30 chars, Subtitle 30 chars, Keyword field 100 chars **comma-separated with no spaces after commas** (every space is a wasted indexed character).
492. `[P0]` Zero terms in the keyword field that already appear in Name or Subtitle. Apple builds search phrases combinatorially across all 160 characters — a repeat is a wasted slot.
493. `[P1]` Strip plurals (Apple stems them), articles, and your own category name (auto-indexed).
494. `[P1]` Localization as keyword expansion, not translation. A properly expanded English app indexes 300+ characters, not 160.
495. `[P2]` Description 4,000 chars and **not indexed on iOS.** Verify nobody's keyword-stuffing it.
496. `[P0]` Custom Product Pages: limit 70 per app (doubled from 35 on Oct 29 2025), and they index organically since July 30 2025. Each keyword combination mapped to only one product page.
497. `[P1]` In-App Events: 10 published, 15 approved. Event name 30 chars, short description 50, long description 120 — **and the event name is indexed for search.** Treat it as an extra keyword slot.
498. `[P0]` Rating above 4.0. Below that, fix the rating before spending on keyword work.
499. `[P1]` Screenshot on-page text influences ranking (Apple OCRs it since 2025). Primary keyword phrase readable in the first 2 screenshots.
500. `[P1]` Apple Ads on your brand term as defense, plus a broad-match discovery campaign at low bid purely to harvest real search terms — the only first-party App Store query data that exists.
501. `[P0]` **Google Play diverges sharply: short description 80 chars IS indexed, full description 4,000 chars IS indexed.** Running identical metadata on both stores forfeits Play organic. First 167 chars carry disproportionate weight.
502. `[P1]` Play keyword density ~2–3% per term, max 5 repetitions of the primary. Above that, the spam filter suppresses.
503. `[P1]` **Review responses are a direct Play ranking factor** (indirect on iOS). 100% response on ≤3-star within 48 hours.
504. `[P0]` ANR rate below 0.47% of daily sessions, crash rate below 1.09%. Play penalizes ANR far harder than Apple penalizes crashes.
505. `[P0]` **Amazon title = 75 characters as of July 27 2026** (media categories keep 200). Non-compliant titles are being AI-rewritten; Brand Registry sellers get a 14-day review window, others get none.
506. `[P0]` **Item Highlights = 125 chars and IS searchable** (rolled out Aug 10 2026). Amazon confirmed title and Item Highlights are weighted equally. Move overflow title keywords here.
507. `[P0]` **Backend Search Terms = 249 bytes (US/UK/EU), 500 (JP), 200 (IN). Bytes, not characters** — accented = 2, CJK = 3, emoji = 4+. **Exceeding it silently de-indexes the entire field with no error.** Verify by searching `ASIN + backend keyword`; if the ASIN doesn't return, the field is dead.
508. `[P0]` Backend terms: zero words already in title/bullets/description, no commas, no brand names, single spaces.
509. `[P1]` Only the **first 1,000 bytes across all five bullets** are indexed. Target ~200 chars per bullet so all five fit inside the window.
510. `[P0]` **COSMO intent coverage audit.** Amazon's knowledge graph (6.3M nodes, 29M edges, SIGMOD 2024) ranks on intent, not keyword match. Audit against the 15 commonsense relations — Used_For_Func, Used_To, Capable_Of, Used_For_Audience, Used_By, Used_For_Event, Used_On, Used_In_Location, Used_As, Used_With, xInterested_In, and others. **Most listings cover 2–3; average readiness scores 46/100.** Rewrite bullets to answer who/when/where/with what, not to list features.
511. `[P1]` Every structured attribute field filled — these feed COSMO's graph directly. Empty attributes are missing graph edges.
512. `[P1]` A+ image alt-text IS indexed by Amazon search — a commonly missed field.
513. `[P0]` Review velocity per 30 days vs category median. Amazon weights recent rate over lifetime total. Vine for new ASINs.
514. `[P0]` **PPC-to-organic flywheel measured, not assumed.** Chart per keyword: sponsored impression share → sales velocity → organic rank, same timeline. A campaign lifting sales without lifting organic rank is buying revenue, not rank.
515. `[P1]` Etsy: title 140 char cap but first ~40 carry the most weight — a focused 60–80 char front-loaded title beats a stuffed 140. **Exactly 13 tags, 20 chars each, use all 13**, multi-word phrases only, zero duplication with title terms.
516. `[P1]` eBay: title 80 chars, use all 80. **100% of required AND recommended Item Specifics completed** — Cassini's largest single lever. Seller Hub's "add recommended item specifics" prompt count should be zero.
517. `[P2]` Noon (UAE/KSA/Egypt): `[Brand] [Product Type] [Key Attribute] [Model] [Size/Color]`. **Populate Arabic fields separately from English** — Noon indexes both and Arabic queries are a large, undercontested share in Gulf markets. Misplaced category is the dominant cause of zero-impression listings.
