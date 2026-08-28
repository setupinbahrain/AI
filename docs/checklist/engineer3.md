# ENGINEER 3 — The AI Answer Layer (AEO / GEO)

## Crawler access — retrieval eligibility gates everything

317. `[P0]` **Separate retrieval bots from training bots.** Retrieval bots decide whether you can be cited *today*. These must be Allowed: `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User`, `Bingbot`, `Googlebot`. Any under `Disallow: /` = zero citation eligibility on that engine.
318. `[P1]` Training/ingestion tokens (`GPTBot`, `ClaudeBot`, `Meta-ExternalAgent`, `CCBot`, `Amazonbot`, `Google-Extended`, `Applebot-Extended`) — decide per token with a written reason, reviewed quarterly. Blocking them doesn't reduce live citation eligibility, but it does reduce ungrounded-answer presence.
319. `[P0]` **Blocking `Google-Extended` does not remove you from AI Overviews.** It only governs Gemini model training. If someone added it as an "AI opt-out," reverse the assumption.
320. `[P1]` The real Google lever is the Search Console AI-features control (June 2026 rollout). `nosnippet`/`max-snippet:0` also work but kill normal snippets too — all or nothing. Grep templates for stray `data-nosnippet` on body content.
321. `[P0]` **Audit Cloudflare against the September 15 2026 default-block change.** Cloudflare buckets AI traffic into search/agent/training, defaults agent and training to blocked on new sites and free-tier zones, and applies the *most restrictive declared behavior* to multi-purpose crawlers — which can catch Googlebot, Bingbot and Applebot. Security → Bots → AI Scrapers and Crawlers. Screenshot the state. Re-check after Sept 15.
322. `[P0]` **robots.txt allow + WAF block = silent invisibility, and nothing in Search Console reports it.** Filter 30 days of edge logs by UA token. Expect non-zero 200s from `OAI-SearchBot`, `PerplexityBot`, `Claude-SearchBot`, `Bingbot`. Zero hits or all-4xx = blocked.
323. `[P1]` Sustained 429 rate above ~2% on these agents is a config bug, not protection.
324. `[P1]` Allow-list by verified IP + UA, not UA alone. OpenAI, Anthropic, Perplexity and Microsoft all publish JSON ranges.
325. `[P1]` Consent walls: `curl -A "...OAI-SearchBot/1.0"` and inspect. If you get a consent shell instead of article text, the page can't be cited.
326. `[P1]` Bing indexed page count vs sitemap count in Bing Webmaster Tools. Gap over 15% is a problem — ChatGPT retrieval remains partly Bing-dependent, and Copilot is fully Bing.
327. `[P2]` IndexNow enabled — fastest documented path to Bing/Copilot freshness.
328. `[P2]` Claude's web results overlap heavily with Brave Search. If `site:` on search.brave.com returns near-nothing, Claude citation odds are low regardless of on-page work.

## Rendering and parsability

329. `[P0]` **Ship main content in server HTML.** Per Vercel's crawler-log analysis, GPTBot fetched JS files but didn't execute them; ClaudeBot downloaded JS and never executed. OpenAI, Anthropic and Perplexity crawlers do not render JavaScript. Only Googlebot renders reliably.
330. `[P0]` Raw-HTML visible word count ÷ rendered-DOM visible word count ≥ 0.90 per template. Below 0.75 = P0 SSR remediation.
331. `[P1]` No answer content behind JS-hydrated accordions. Static-in-DOM is fine.
332. `[P1]` Every content item reachable via a crawlable `<a href>` in raw HTML.
333. `[P1]` Real semantics — `<main>`, `<article>`, real `<h1>`–`<h3>`, real `<table>`, real `<ul>/<ol>`. Zero `<div class="table">` grid-emulated tables and `<br>`-separated pseudo-lists on money pages.
334. `[P1]` Tables parseable as tables: `<thead>`, `<th scope>`, one fact per cell, no images-of-numbers, no rowspan gymnastics. Run through a markdown converter and confirm the grid survives with headers intact.
335. `[P1]` **Run every priority page through a text-extraction proxy and read what comes out** (`https://r.jina.ai/<url>`). That's roughly what the model sees. Confirm boilerplate is minimal and the answer is in the first ~30%.
336. `[P2]` Boilerplate ÷ total extracted tokens under 0.30 on article templates.
337. `[P1]` Canonical, non-parameterized, stable URLs for citation-earning assets. Crawl them monthly for 200 status.
338. `[P2]` No `X-Robots-Tag: noindex` on JSON/data endpoints — agentic browsers fetch structured endpoints directly.

## Retrieval mechanics — chunk-level hygiene

The unit of competition is the passage, not the page. Ahrefs found only ~37.9% of AI-Overview-cited URLs rank in the organic top 10 (Jan 2026, 863k SERPs, 4M AIO URLs), down from ~76% in July 2025.

339. `[P0]` Every H2/H3 section independently comprehensible. Test: copy one section alone into a blank doc, hand it to someone cold, ask what it's about. If they can't say, rewrite.
340. `[P0]` **No cross-chunk pronoun dependency.** Ban section-opening `It`, `This`, `They`, `The company`, `As mentioned above`, `The latter`. Regex the CMS export for `^(It|This|They|These|Those|As mentioned)\b` at paragraph starts after an `<h2>`/`<h3>`. Target zero.
341. `[P0]` Primary entity named at least once in every H2 block. Antecedent supply, not keyword stuffing.
342. `[P1]` Each H2 section 200–400 words (~250–520 tokens). Production RAG defaults sit at 400–512 tokens with 10–20% overlap. Sections over 800 words get split; under 40 words get merged.
343. `[P1]` **Answer within 25 words of the heading.** Heading-to-answer proximity is the single most controllable passage variable. No throat-clearing preamble.
344. `[P1]` Average sentence ≤22 words on answer paragraphs, paragraphs ≤4 sentences. Three-clause compounds split badly across chunk boundaries.
345. `[P1]` Never split a table across a heading boundary or paginate it. Table + caption + interpretive sentence stay contiguous.
346. `[P1]` Every table has a preceding sentence naming the entities compared and the dimension of comparison. Tables embed poorly without a natural-language anchor.
347. `[P1]` Each `<li>` ≥8 words containing a noun. "Faster" / "Cheaper" are useless in isolation.
348. `[P2]` 40–60 word "Key facts" block near the top of every page over 1,200 words — the highest-probability extraction target.
349. `[P2]` Units, currency, date and scope inside the sentence containing the number. "Grew 34%" is unciteable; "Revenue grew 34% year over year in FY2025" is.
350. `[P1]` Stable slugified `id` on every H2/H3 — AI Overviews and AI Mode deep-link to fragments. IDs don't change on republish.
351. `[P2]` Heading text is semi-permanent. Changing wording resets whatever passage history exists.

## AEO — Google surface mechanics

352. `[P1]` **Re-baseline featured snippet effort — the surface collapsed.** Third-party tracking shows snippets down over 90% desktop and mobile between April 2025 and July 2026; Glenn Gabe's per-site GSC analysis showed 35–57% drops as early as March 2025. Measure *your own* footprint in Semrush or Ahrefs before allocating budget. Down over 50% YoY → demote to P2.
353. `[P2]` Where snippets still fire: paragraph truncates ~40–60 words / ~300 chars; list shows ~8 items; table shows ~3 columns × ~9 rows.
354. `[P1]` **Query fan-out is the mechanic that matters now.** AI Mode decomposes one question into many sub-queries fired independently — a page can be cited for a sub-query it doesn't rank for. Each priority page carries 5–12 question-form headings mapped to distinct sub-intents, not paraphrases of the head term.
355. `[P1]` Build the fan-out map before writing. Minimum 10 sub-queries per pillar, each with an owning heading. Sources: Ahrefs Matching/Related terms + Search Suggestions, Semrush Keyword Magic → Questions, plus running the query in AI Mode and harvesting the follow-up chips.
356. `[P1]` PAA capture: heading text = the PAA string verbatim, answer 30–50 words directly beneath, detail follows.
357. `[P1]` Direct-answer pattern: sentence 1 = the answer, declarative, entity-named, no hedge. Sentence 2 = the qualifier. Sentence 3 = the number or source. First sentence contains no "it depends" or "in this article we'll."
358. `[P0]` **Stop expecting anything from FAQPage schema in Google Search.** Rich results stopped May 7 2026; the search appearance, rich result report and Rich Results Test support dropped June 2026; API support ended August 2026. Remove FAQ rich-result KPIs. **Don't rip out the markup** (zero cost to keep). Keep the visible Q&A content — that's what feeds passage retrieval.
359. `[P1]` Convert FAQ accordions to visible, expanded, heading-based Q&A. The value migrated from the rich result to the chunk. Real `<h3>` elements with visible answer text in raw HTML, not `<details>` that hydrate client-side.
360. `[P1]` Definition blocks: "**X** is a [category] that [function], used by [who] to [outcome]," ≤35 words, term as grammatical subject.
361. `[P1]` Comparison tables: entity names in the first column, one attribute per remaining column. No merged cells, no ✓/✗ without a text equivalent, no ratings encoded only as star images.
362. `[P2]` One-sentence verdict line under every comparison table: "For [use case], [X] is the better choice because [reason]." That's the sentence models quote.
363. `[P2]` Voice answers: 25–35 words, conversational syntax, grade 6–8 reading level, no parentheticals, no "see table below."
364. `[P1]` HowTo content stays as visible numbered steps with imperative-verb openers. Rich results were deprecated in 2023; the structure still helps extraction.
365. `[P1]` **Schema: implement for the surfaces that still render it, not as an AI ranking lever.** Microsoft's Fabrice Canel confirmed (SMX Munich, March 2025) that schema helps Bing's LLMs. A Search Atlas analysis found no correlation between schema coverage and LLM citation rates across OpenAI/Gemini/Perplexity. Ship it, validate it, don't budget it against an AI-citation KPI.

## GEO — what actually gets a passage cited

Grounding: the 2023 Princeton/Georgia Tech GEO paper reported ~41% relative gain from adding quotations — but within a fixed five-document context. The 2026 critical survey is blunt: effects are conditional on retrieval, commercial engines show 11–18% URL-level overlap run to run, Jaccard 0.34–0.42, and ~57.8% of repetitions may not trigger search at all. Measure in aggregate, never on single runs.

366. `[P0]` **Retrieval eligibility beats phrasing.** SAGEO Arena found body-only "GEO rewrites" cut top-20 presence by 9% and final citations by 6%. Any GEO rewrite must hold or improve organic position for the head term. Roll back on a 3-position median loss.
367. `[P0]` **≥1 original attributable statistic on every priority page** — a number that exists nowhere else on the web, from your own data, with sample size and date: `n = 1,842 responses, collected March 2026`.
368. `[P1]` Stat format: number + unit + subject + timeframe + method, one sentence, ≤30 words, adjacent to a heading.
369. `[P1]` One original-research asset per topic cluster per year, with a permanent methodology section and a machine-readable data table. Competitors can copy your prose, not your dataset.
370. `[P1]` ≥2 named-source quotations per long-form asset: `"<quote>," said <Name>, <Title> at <Org>.`
371. `[P1]` ≥10 distinct real entities named per priority page — products, companies, standards, people, places, regulations — with correct canonical spellings. Models retrieve on entities.
372. `[P1]` ≥3 outbound links to non-competing authoritative domains per long asset. Zero dead ones — link-check monthly.
373. `[P0]` **Freshness is manufactured by updating.** Seer Interactive (7,683 dated pages, 47,097 citations across ChatGPT/Gemini/Perplexity, March–June 2026): 75% of cited pages updated within the last year, 88% within two. Per engine — Gemini 78%/90%, ChatGPT 73%/87%, Perplexity 65%/83%. Critically, only 42% were fresh by *original publish* date vs 72% by *last update*. Target: ≥90% of priority URLs updated within 365 days.
374. `[P0]` Substantive updates only. Each refresh changes ≥15% of body tokens, or adds/replaces a data point. Log the diff.
375. `[P1]` Dates agree in three places within 24 hours: visible on-page, `datePublished`/`dateModified` in JSON-LD, sitemap `<lastmod>`.
376. `[P1]` Automated audit comparing `dateModified` against git/CMS revision history. Never backdate ahead of real changes.
377. `[P1]` Cut filler tokens — delete any paragraph containing no proper noun, no number, and no verb of action. Long intros and restatement lower information-per-token and depress embedding match.
378. `[P1]` Remove hedges where facts exist. (Caveat from the 2026 survey: generic "confidence-boosting tone" showed unstable effects — this is about removing hedges, not asserting things you can't support.)
379. `[P1]` Named author on every asset with bio, credentials, `Person` schema, `sameAs` to LinkedIn/ORCID/personal site, and an author archive page. Zero "Admin" or "Editorial Team" bylines on YMYL or expertise content.
380. `[P2]` "Methodology" and "Last reviewed by" blocks on 100% of original-research pages.
381. `[P1]` **Match the answer format the engine wants.** Run the target prompt in ChatGPT, Perplexity and AI Mode, note the response *shape*, make sure your page contains it. Comparison → table. Process → numbered list. Definition → paragraph. Ranking → ordered list with one-line rationale per item.
382. `[P1]` ≥2 sections per pillar covering the constraint sub-intents competitors skip: "when not to use X," "X limitations," "X vs [alt] for [edge case]," pricing objections.
383. `[P2]` Numeric price or range visible in raw HTML on commercial pages. "Contact us for pricing" is unciteable in a price comparison.
384. `[P2]` One label per concept. Alternating between "workflow automation" and "process orchestration" splits your embedding footprint. Keep a controlled-vocabulary sheet.
385. `[P2]` One canonical URL per key entity claim (pricing, integrations, certifications, leadership), internally linked consistently, so third parties and models converge on one source.

## Off-domain — where citations actually come from

Semrush's 230k-prompt / 100M-citation study (July–Oct 2025) found Reddit, Wikipedia, LinkedIn, YouTube and Medium dominating, with sharp platform differences — Wikipedia ~20% of ChatGPT responses but only ~2% of AI Mode. ChatGPT's Reddit citation rate swung from ~60% to ~10% within six weeks in 2025. Cleanlist's 5,000-query B2B tracking (Q1 2026): vendor-owned domains 28.4% ChatGPT / 22.7% Perplexity, review aggregators 14.2% / 11.5%, Reddit 16.8% / 24.3%. **Roughly 70–75% of citations come from sources you don't own.**

386. `[P0]` **Run a citation-source audit before choosing channels.** For your top 30 prompts, log every cited domain across ChatGPT, Perplexity, AI Mode, Copilot, Claude. Rank by frequency. Build the plan from *that* list, not a generic "Reddit + YouTube" assumption.
387. `[P1]` Reddit: identify the 5–10 subreddits actually cited for your prompts, participate with a real account, disclose affiliation per subreddit rules. Astroturfing gets detected and banned, and Google's spam systems explicitly target manufactured mention-building.
388. `[P1]` Quarterly review of whether your top cited third-party domains are still crawlable by your target engines. Reddit gates crawler access contractually; multiple large publishers threatened to block Google AI crawlers in July 2026. A partner blocking a crawler silently removes your mentions from that engine.
389. `[P1]` YouTube: manual (not auto-only) captions, chapters in the description, a 100-word text summary with entity names, and the video embedded on the matching on-domain page.
390. `[P1]` G2 / Capterra / TrustRadius — note G2 announced acquisition of Capterra, Software Advice and GetApp from Gartner in January 2026; the landscape is consolidating. Claimed profile, ≥25 reviews, category page presence, feature/pricing fields complete, comparison pages against your top 3 named competitors.
391. `[P1]` Trustpilot and industry review platforms: claimed, verified, ≥4.0, ≥5 reviews/month, every negative answered — models quote responses.
392. `[P1]` **Third-party "best X" listicles are the retrieval substrate for recommendation prompts.** For each of your top 10 commercial prompts, list the top 5 cited listicle URLs, confirm inclusion or run a documented outreach attempt. Track inclusion rate ≥60%.
393. `[P2]` LinkedIn is the #1 cited domain in Google AI Mode per Semrush. Complete company page, ≥2 substantive posts/week from named executives, articles not just status posts.
394. `[P1]` Digital PR aimed at the specific domains in your citation audit — not generic link building. Success metric = new citations in tracked prompts, not DR of the link.
395. `[P2]` Podcast appearances with transcripts published as HTML text on the host's site, not audio-only or PDF-only.

## llms.txt — honest status

396. `[P2]` **Do not build a program around it.** Ahrefs analyzed 137,210 domains' server logs in May 2026: 28% published an llms.txt, **97% of those got zero requests that month**. Of requests that did land, AI bots were 19.5% — AI *retrieval* bots at 1.1%. Slackbot fetched llms.txt more often than PerplexityBot. SEO audit tools were the largest fetcher category at 21.7%. Google has publicly stated no AI system currently uses it. Keep one if you already have it (near-zero cost). Don't hand-maintain it. Don't report on it.
397. `[P2]` If you ship one, treat it as public and security-sensitive — no staging URLs, internal docs, unreleased-product paths, admin routes.
398. `[P2]` The one defensible case: developer/agent docs discovery. Agentic infrastructure was the largest AI-bot slice (10.5%) of the traffic llms.txt does receive.
399. `[P1]` Spend the effort on the actual retrieval path instead: clean HTML, sitemaps with accurate `lastmod` (≥95% accuracy against real change dates), IndexNow, unblocked retrieval crawlers.

## Local ∩ AI

400. `[P0]` GBP complete and active — AI Mode local answers lean on GBP data plus unstructured citations from blogs, news, community pages and social.
401. `[P0]` **Bing Places claimed and verified — ChatGPT does not use Google Business Profile.** Its local pipeline is Bing-integrated. Categories and hours match GBP exactly.
402. `[P0]` Apple Business claimed — verified place card, hours, categories, photos, for Apple Maps and Siri surfaces.
403. `[P0]` NAP character-identical across GBP, Bing Places, Apple Business, Yelp, website footer, and `LocalBusiness` schema. Any variance is an entity-splitting risk.
404. `[P1]` Claimed profiles on the 3–5 directories that appear in *your* local prompt audit. ChatGPT's local sources repeatedly include Yelp, Tripadvisor, BBB, MapQuest, Yellow Pages, OpenTable, Booking.com by vertical.
405. `[P1]` ≥5 local editorial mentions per location naming business + city in the same sentence: city guides, "best of" roundups, local news, tourism boards, chamber directories.
406. `[P1]` ≥50 Google reviews per location, ≥4.3 average, ≥5 new/month, ≥80% owner-response within 72h. Models quote review text *and* response text.
407. `[P1]` Location pages ≥500 unique words naming neighborhoods and landmarks, real embedded map, staff names, `LocalBusiness` JSON-LD with `geo`/`openingHoursSpecification`/`areaServed`/`sameAs` to that location's GBP/Yelp/Bing listings. Under 30% cross-page similarity.
408. `[P1]` Local sub-intents as question-form H3s with ≤50-word answers: parking, accessibility, booking, price range, "open now" edge cases, languages spoken, payment methods.
409. `[P2]` Bookable inventory machine-accessible, not phone-only. Google's I/O 2026 announcements extended agentic booking to local services, including Search placing calls to businesses.
410. `[P1]` **Local AI results are personalized and non-reproducible** — each user sees different AI Mode results for the same local query. Measure as a rate across many sampled sessions and locations, never from one screenshot.
411. `[P2]` Menus and service lists as HTML text on-site, not PDF or image. New GBP photos monthly.

## Stop doing these

412. `[P0]` "Publish llms.txt and AI engines will read it" — 97% got zero fetches.
413. `[P0]` "Block Google-Extended to opt out of AI Overviews" — it only governs Gemini training.
414. `[P0]` "Add FAQPage schema for AI visibility" — rich results ended May 7 2026.
415. `[P0]` "Schema markup is an AI ranking factor" — only Microsoft has confirmed it helps its LLMs. Vendor stats like "36% more likely to appear in AI summaries" have no traceable methodology.
416. `[P0]` "Chunk your content into small pieces for AI" — Google's guidance explicitly says there's no requirement to. Coherent sections with self-contained meaning ≠ mechanical fragmentation.
417. `[P0]` "Rewrite your content to sound machine-friendly" — C-SEO Bench found only 3 of 54 method-domain combinations significantly positive, and gains erode as tactics spread.
418. `[P0]` "Buy brand mentions to boost AI visibility" — Google states its existing spam systems already handle this.
419. `[P0]` "GEO increases visibility by 40%" — the 2026 survey rejects this as a general claim.
420. `[P1]` "Rank #1 and you'll be cited" — only ~37.9% of AIO-cited URLs are in the top 10; ~31% come from positions 11–100 and ~31% from beyond 100. AI Mode organic-top-10 overlap has been measured around 14%.
421. `[P1]` Keyword density targets — null to negative across every GEO benchmark.
422. `[P1]` Hidden text and white-on-white "AI instructions" — a spam and security liability. Agentic browsers treat injected instructions as an attack surface.
423. `[P1]` Body-only optimization as a standalone project — SAGEO Arena measured it as net-negative.
424. `[P2]` One blended "AI visibility score" — mention rate, citation rate, share of voice and sentiment move independently across engines.
