# ENGINEER 2 — Local, International, E-commerce, Enterprise

This is the heaviest group because it's where the local pack is won.

## GBP profile completeness

144. `[P0]` Business name ≤100 chars. Name in GBP === storefront signage === website logo/footer. Photograph the signage and diff character by character. Any descriptor not on the sign is a violation and a revert vector — despite keywords-in-title scoring #3.
145. `[P0]` **Primary category by method, not guesswork.** Pull the top 3 in the 3-pack for your money keyword, extract their primary category via the PlePer Chrome extension or GMBspy, tally, set yours to the modal category. Primary category is factor #1 (227). Pick the *narrowest* accurate one.
146. `[P0]` Up to 9 additional categories (10 total, factor #8 at 173). Every secondary genuinely offered. Test one category change at a time with a 7×7 grid before and 14 days after.
147. `[P0]` Removing a wrong secondary is worth as much as adding a right one.
148. `[P0]` Address is a real, staffed, signed location. "Physical address in search city" is factor #4 (213). If target city ≠ address city, you're structurally capped — no on-page work substitutes.
149. `[P0]` Address **visible**, not hidden (factor #7, 176) — for storefronts. Inverse for SABs, see below.
150. `[P0]` Suite in Address Line 2, never appended to Line 1. `Suite 200` not `Ste. 200` not `#200`. Virtual offices, coworking hot desks, mailbox stores = automatic removal.
151. `[P0]` Map pin at the **customer entrance**, not the parcel centroid (factor #10, 165). Verify by requesting directions from 3 points in your radius and confirming the route ends at the door. Misplaced pins cost 1–3 grid positions in dense blocks.
152. `[P0]` Hours accurate **and** open during peak query hours. "Open at time of search" is the new #5 factor (189); "proper hours set" jumped 64 positions to #21. Pull your GBP query-time distribution, overlay your open window. If 30%+ of volume falls outside, you're invisible for that share.
153. `[P1]` Special hours populated 12 months forward. Quarterly cron. Missing ones trigger "Hours may differ" suppression.
154. `[P1]` More hours set where the category offers them: Delivery, Takeout, Drive-through, Senior hours, Kitchen, Pickup.
155. `[P0]` Local area code as primary, never toll-free. `(555) 123-4567` on-site, `+15551234567` in `tel:` and schema.
156. `[P0]` Website field points to the location-specific landing page for multi-location. 200 status, no redirect chain.
157. `[P1]` UTM-tag the GBP website link: `?utm_source=google&utm_medium=organic&utm_campaign=gbp_website&utm_content=<location_slug>`. Same on booking (`gbp_booking`), menu (`gbp_menu`), each post (`gbp_post_<yyyymm>`). Validate GBP "Website clicks" vs GA4 sessions monthly — over 20% variance means re-check.
158. `[P0]` Description: 750 chars, only ~250 visible before "Read more." Primary service + city inside the first 250, as prose. **Keyword-stuffing the description is a scored negative (21).** Target 1 exact-match term, 2–3 semantic variants, 1–2 city mentions across the full 750. No URLs, no phone numbers, no price language.
159. `[P0]` Opening date matches domain WHOIS creation, first citation date, and business registration. Mismatches trigger suspension at re-verification.
160. `[P1]` Every applicable attribute set — accessibility, payments, amenities, service options, planning, and identity attributes. Identity attributes surface as Maps filter chips: free eligibility for filtered searches.
161. `[P1]` Services: **use Google's predefined services first** — they map to Google's taxonomy. Predefined services jumped from #81 to #22 in 2026, and "keywords in GBP services" rose 75 positions. Then add custom. Each description ≤300 chars, containing service term + city.
162. `[P1]` Service count ≥ competitor median. "Keywords in GBP service descriptions" is the #2 conversion factor (93).
163. `[P1]` Products: name ≤58 chars, description ≤1,500 chars, price or range set, image ≥720×720. Service businesses should use Products for packaged offerings.
164. `[P2]` **Do not build a Q&A seeding workflow — the feature is gone.** Migrate your seeded answers to: 300-char service descriptions, the 750-char description, photo captions, an FAQ block on the location page, and prompts to reviewers. "Ask Maps" synthesizes from reviews, description, services and attributes — those are your Q&A surface now.
165. `[P1]` Booking link via a Google-supported reservation partner where one exists (renders a native Book button); otherwise manual appointment URL. Verify it renders on mobile Maps.
166. `[P2]` WhatsApp contact option (added April 2026) — enable if your market uses it.
167. `[P2]` Menu link: Google auto-generates menus from photos/PDFs since April 2026. Audit the auto-extraction — you inherit its OCR mistakes. Upload a clean structured menu to override.
168. `[P2]` All social profile slots populated — "social profiles linked to GBP" is the #5 conversion factor (85).
169. `[P1]` **Owner activity frequency is the #3 conversion factor (92).** Log in and make a real edit or upload at least weekly. Audit via the GBP activity log.

## The three pillars — diagnosis before work

170. `[P0]` **Proximity** (factor #2, 225) isn't directly controllable. What you can do, in order: pin at entrance → quantify radial decay with a 9×9 grid before promising anything → legitimate additional locations inside the target city (real, staffed, signed) → accept the cap and compete on prominence to widen the radius.
171. `[P0]` **Relevance** levers ranked: primary category → name terms → additional categories → services → description → attributes → landing page title/H1/content. This is the only pillar you can max out in a week.
172. `[P0]` **Prominence** levers ranked: review count + rating + velocity → links to the location page → mentions/citations → behavioral engagement → press. Prominence is what expands your ranking *radius*.
173. `[P1]` **Diagnostic split — do this first.** Run a grid scan. Rank poorly *at the pin* = relevance or a penalty. Rank #1 at the pin and collapse 2km out = prominence. Never work both blind.

## NAP consistency

174. `[P0]` Write the canonical NAP string once, exact to the character including punctuation, abbreviation style, suite formatting, phone formatting. Every submission references that document. Citations are only ~5% of weight — but *inconsistency* is a trust penalty, not a ranking factor. Hygiene, not growth.
175. `[P0]` Baseline audit with BrightLocal Citation Tracker **and** Whitespark Local Citation Finder on the same seed. Neither has full coverage. Log to a sheet: Platform | URL | Current NAP | Correct? | Owner? | Fix method | Status.
176. `[P0]` Duplicate GBP detection: search Maps for your phone, then your exact address, then brand + city. Duplicates split review equity and can suppress the primary listing entirely.
177. `[P1]` Aggregator submissions: Data Axle, Foursquare, Localeze. Yext-style listings are *rented* — cancel and they revert. Prefer permanent manual placements on tier-1, aggregators for long-tail propagation.
178. `[P1]` 40+ live consistent tier-1 citations before closing this line item: Apple Business, Bing Places, Yelp, Facebook, Nextdoor, BBB, Yellow Pages, chamber, plus every vertical directory.
179. `[P1]` Consistent human-readable format on the public web, consistent E.164 in machine-readable slots. Site-wide regex crawl with Screaming Frog custom extraction: `\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}`.
180. `[P1]` NAP in crawlable HTML text, not an image, not client-side injected. Verify in Screaming Frog text-only mode.
181. `[P2]` After any move: clear every stale citation with the old address *before* the new one propagates, or Google resolves conflicting entity data against you. Search `"<old address>"` and clear every result.

## Review engineering

182. `[P0]` Pull the review count of every business in the 3-pack for your target query. Set the 90-day target at **pack median + 20%**. Review quantity is factor #9 (170).
183. `[P0]` Rating floor ≥4.5 (factor #6, 181). Below 4.2 you're excluded by users even when you rank.
184. `[P0]` Velocity steady, never bursty. Flat-or-rising line, no month at 0, no month above 4× trailing average. Bursts trip the Gemini pre-publication filter deployed April 16 2026.
185. `[P0]` **Re-audit against the April 17 2026 policy.** Now banned: staff review quotas ("3 reviews per tech per week"), and asking customers to name a specific employee. If your SMS says "mention your technician by name," delete it today. Still banned: gating, incentives of any kind, review swaps, employee reviews of their own employer.
186. `[P0]` Request at point of service completion via SMS, single-tap to `https://search.google.com/local/writereview?placeid=<PLACE_ID>` or the GBP short link. Under 10% request-to-review conversion means the link or timing is broken.
187. `[P1]` You can't script review content, but you can prompt topically: "It'd help others if you mentioned which service we did and the area you're in." Audit the last 50 reviews for service term and city — target ≥40%. This directly feeds "Ask Maps" synthesis.
188. `[P0]` 100% response rate within 24–48h, negatives within 24. **Replies now enter a moderation queue before publishing (May 2026)** — measure time-to-reply-*published*, not time-to-submit.
189. `[P1]` Reply content varies. Templated near-duplicate reply sets get flagged. Audit for near-duplicates.
190. `[P2]` If you use GBP's AI reply suggestions, edit every one — unedited, they produce exactly that duplicate pattern.
191. `[P1]` Healthy distribution is roughly 80–90% 5-star, 8–15% 4-star, small tail. 200 reviews at a perfect 5.0 with zero 4s reads as manufactured.
192. `[P1]` Photo reviews carry more weight and render more prominently. Target ≥15% of reviews with media.
193. `[P1]` ≥3 non-Google platforms with ≥10 reviews each and rating ≥4.0: Yelp, Facebook, Tripadvisor, BBB, Angi, Thumbtack, Trustpilot, plus vertical. These feed Google's prominence assessment *and* AI answers.
194. `[P1]` `AggregateRating` on your own site only for reviews collected on your own site. Marking up GBP reviews as `AggregateRating` is a policy violation and manual-action risk.
195. `[P1]` Fake-review removal: flag via three-dot menu → wait 5 business days → escalate through GBP Support → then the **Business Redressal Complaint Form** with a spreadsheet of review URLs, reviewer profile URLs, and the specific policy clause. Success rate rises sharply with documented evidence.
196. `[P2]` Emoji reactions on Maps reviews (live April 2026). "Quantity of reactions to photos/videos" is the **#1 conversion factor (100)**. Don't manipulate it — post media worth reacting to.

## Service-area business rules

197. `[P0]` **Showing an address for a pure SAB is the single highest suspension-risk factor in the 2026 study (105).** No staffed, signed, visitable location = hide the address. That costs you factor #7. It's the correct trade. Don't gamble.
198. `[P0]` **Overlapping service areas across multiple GBPs = suspension risk 102** (second highest). Map every profile you own — zero overlap.
199. `[P0]` Max 20 service areas by city/postal code/region, **not radius**. Total boundary within ~2 hours driving from base. **Exceeding it = suspension risk 82.** Measure farthest centroid to base in Maps driving time.
200. `[P1]` Hybrid (storefront + service area) may show both — only if you genuinely serve walk-ins during posted hours.
201. `[P1]` Service areas don't meaningfully extend ranking radius. Proximity still governs. Use them for eligibility and clarity; grid coverage comes from prominence.
202. `[P1]` Service-area edits take up to 48 hours to propagate. Don't re-edit inside that window — it re-queues review.

## Posts, photos, freshness

203. `[P1]` **Freshness window tightened to ~30 days (May 2026)**, photos sort most-recent-first. Never a 30-day gap in owner-uploaded media. Monthly minimum, weekly in competitive markets.
204. `[P1]` Posts: 1,500 char limit, only ~80–100 render before mobile truncation. Front-load service + city in the first 80. Cadence 1–2/week. Event/Offer title ≤58 chars.
205. `[P2]` Multi-location post scheduling (April 2026) — vary copy per location. Identical posts across 40 locations is a duplicate pattern.
206. `[P1]` Every post gets a CTA button with a UTM'd destination. A post with no measurable click is a post you can't defend.
207. `[P0]` **Geotagged photos do not improve rankings. Google strips EXIF on upload.** Tested repeatedly, no credible 2026 source supports it. Stop paying for geotagging tools. What matters: real original imagery. **Stock and AI-generated photos are now restricted, and AI-generated media carries a suspension risk score of 45.**
208. `[P1]` Photos: JPG/PNG, 10KB–5MB, min 250×250, recommended 720×720+, well-lit, no filters, no text overlays or watermarks on interior/exterior shots. Audit the existing library and delete anything stock or AI-generated.
209. `[P1]` All six photo categories populated: Logo, Cover, Exterior (≥3, one showing signage and entrance), Interior (≥5), At work/Team (≥5), Product. 2026 guidance elevates 360° photos, virtual tours, before/after.
210. `[P1]` Video: ≤30s, ≤75MB, 720p+. At least 3 uploaded. Video is under-supplied in most local verticals.
211. `[P2]` Cover photo and logo are *preferences*, not guarantees — Google picks what displays. Set both, don't over-invest.

## Local landing page architecture

212. `[P0]` One indexable page per location, `/locations/<city>-<state>/`. The GBP website URL resolves 200 with no redirect.
213. `[P0]` **The March 2026 core update explicitly targeted thin templated location pages.** Run Screaming Frog → Content → Near Duplicates at 90%. Any pair above 90% gets rewritten. Live demotion vector, not theoretical.
214. `[P0]` Per-location minimums: staff names and photos, location-specific testimonials, real landmarks and neighborhoods, parking/transit instructions, service nuances. ≥600 words genuinely unique.
215. `[P1]` `/services/<service>/<city>/` matrix only where you have differentiated content and real delivery. A 200-page programmatic city matrix with swapped nouns is exactly what March 2026 hit.
216. `[P1]` Title: `<Primary Service> in <City>, <ST> | <Brand>`. Note the 2026 study scored **title tag length at #184 — near the bottom**, debunking the 60-char rule. Optimize for click intent, not character count.
217. `[P1]` Embedded map: iframe embed of *your own GBP listing* (search exact business name in Maps → Share → Embed), lazy-loaded. Verify it resolves to your actual Place ID, not a generic address pin.
218. `[P1]` Driving-directions block: text directions from 3–5 named landmarks/highways in crawlable HTML. This is where legitimate local-entity language lives without stuffing.
219. `[P1]` Internal linking: home → locations hub → each location page, ≤3 clicks. Location pages link to service pages and back with city-qualified anchors. Zero orphans.
220. `[P1]` Location page CWV on **field** data: LCP <2.5s, INP <200ms, CLS <0.1, mobile.

## LocalBusiness schema depth

221. `[P0]` Most specific subtype (`Dentist`, `Plumber`, `Attorney`, `HVACBusiness`), not bare `LocalBusiness`.
222. `[P0]` `@id` graph with stable IDs: `https://example.com/#organization`, `https://example.com/locations/austin-tx/#localbusiness`. Reference by `@id`, never re-nest duplicates.
223. `[P0]` Required: `name`, full `PostalAddress` (streetAddress, addressLocality, addressRegion, postalCode, addressCountry), `telephone` E.164, `url`, `image`.
224. `[P0]` `geo` as `GeoCoordinates` to **6 decimal places**, taken from your actual pin position, not a geocoder guess. Paste them into Maps and confirm they land on the entrance.
225. `[P1]` `openingHoursSpecification` array with `dayOfWeek`, `opens`, `closes` in 24h HH:MM, exactly matching GBP. Add `validFrom`/`validThrough` for holidays. Given open-at-time-of-search is factor #5, hours consistency across GBP + schema + site is a real signal.
226. `[P1]` `hasMap` pointing to the Maps place URL (`?cid=` or full place URL).
227. `[P1]` `sameAs`: GBP place URL, Facebook, LinkedIn, Yelp, Apple Business, Instagram, industry directories, Wikidata. This is your entity-disambiguation payload for Google *and* AI engines.
228. `[P1]` `areaServed` mirroring exactly the ≤20 GBP service areas. Identical sets.
229. `[P2]` `priceRange`, `department` for multi-department locations.
230. `[P1]` `Organization` at parent level with `subOrganization`/`branchOf` linking each `LocalBusiness` node by `@id`. Multi-location entity graphs resolve badly without this.
231. `[P2]` `Service` schema on service pages with `provider` referencing the `LocalBusiness` `@id`.
232. `[P1]` Deploy server-side in the HTML source, not GTM. `view-source:` must contain the JSON-LD.

## Local link building (15% of pack weight)

233. `[P0]` Build to the **location page**, not just the homepage, wherever the context is local.
234. `[P1]` Chamber of Commerce member directory listing — verify the link is followed and NAP matches canonical.
235. `[P1]` Local sponsorships: youth sports, 5Ks, school fundraisers, food banks, theatre. $250–$2,000 range, highest-ROI local links available. Confirm the sponsorship page carries a followed link.
236. `[P1]` Local news/PR: hiring milestones, new location, community initiative, expert commentary. Pitch city papers, local TV site, regional business journal. Even a brand+city mention without a link counts — **"mentions are the new link" for AI search per the 2026 study**.
237. `[P1]` Geo-relevant directories: city business directory, neighborhood association, BID/downtown association, tourism board, regional trade association.
238. `[P1]` Supplier/vendor/partner "where to buy" and "our partners" pages — high relevance, routinely overlooked.
239. `[P2]` Skip scholarship link schemes and scaled "local resource page" outreach. Devalued and pattern-detectable.
240. `[P1]` Ahrefs Link Intersect or Semrush Backlink Gap against the current 3-pack, filtered to locally relevant RDs. Match their local-domain RD count within 90 days.
241. `[P2]` Exact-match anchors over ~10% of local links is a footprint.

## Behavioral signals (20% of pack weight — second largest bucket)

242. `[P0]` Export GBP Performance monthly: Searches (Direct/Discovery split), Calls, Messages, Bookings, Directions, Website clicks. **GBP retains a limited history window — export or you lose it.**
243. `[P1]` Map-pack CTR proxy: `(Website clicks + Calls + Directions) ÷ total Searches`, tracked MoM. Rising rank with falling engagement means your listing presentation is losing the click even when eligible.
244. `[P1]` Direction requests are the strongest local-intent behavioral signal. Correlate with grid position changes — sudden drops often precede rank drops.
245. `[P1]` Instrument the GBP call button separately from website calls. Track answer rate and after-hours miss rate. **Google's AI now calls businesses on customers' behalf (rolling out 2026)** to ask about pricing, availability, wait times, hours and inventory — an unanswered line degrades the data Google collects about you.
246. `[P1]` GBP-sourced session engagement in GA4 filtered to `utm_campaign=gbp_website`. Below site average = your landing page is failing the click you earned.
247. `[P2]` Enable GBP messaging only if you can hold under 24h response. Google surfaces average response time.
248. `[P2]` "Place topics" matching your keywords is the #4 conversion factor (89) — Google extracts these from review text. You influence them through review prompting.

## Verification, suspension, multi-location

249. `[P0]` Verification methods expanded May 2026: **call, text, or WhatsApp** now alongside video, postcard, email, Search Console. Choose the least invasive offered.
250. `[P0]` Video verification, one unbroken take, daylight: (1) exterior signage with name legible, (2) street/surroundings proving location, (3) entering the building, (4) interior with branded equipment/inventory, (5) proof of management — keys, POS login, branded paperwork, mail addressed to the business. No cuts, no zooming past required steps.
251. `[P0]` **The April 27 2026 mass-suspension wave was tied to user-account restrictions, not profile violations.** The Google account owning the profile must be in good standing, recovery email and phone current, 2FA on. A restricted owner account takes down every profile it manages.
252. `[P0]` Profile owned by a company-controlled Google account — not an employee's personal, not the agency's. Owner role for the business, Manager for the agency. Audit the user list quarterly.
253. `[P1]` Suspension recovery: (1) stop editing, (2) screenshot the pre-suspension state if you have it, (3) identify the trigger — recent edit, name/address/category change, SAB address exposure, (4) fix the underlying violation, (5) submit reinstatement with utility bill at the address, business licence, storefront photos with signage, lease, (6) escalate via the GBP Community forum with a Product Expert if the first appeal fails.
254. `[P1]` **Never change name + address + category simultaneously.** One material edit at a time, 14 days apart. Bulk simultaneous edits are the most common self-inflicted suspension.
255. `[P1]` Multi-location: bulk management once over 10 locations. Unique landing page, unique phone, zero service-area overlap, location-specific photos per location. Shared phone numbers across locations is a duplicate-signal risk.
256. `[P2]` Practitioner listings: must be the individual's name; one practitioner can't have multiple listings at the same practice. Departing practitioner listings get removed, not repurposed.
257. `[P2]` Adding city names to the business name ("Brand Austin") is a violation unless it's the legal registered name.

## Spam fighting

258. `[P0]` Audit the current 3-pack for keyword-stuffed names. Compare GBP name against (a) website logo, (b) storefront on Street View, (c) business registration. Any mismatch is reportable. **Removing one spam competitor is often faster than out-ranking them.**
259. `[P0]` Fake-location detection: Street View at the pin — residential house, empty lot, UPS Store = violation. Address shared by 5+ businesses = virtual office. 24/7 hours in a category that can't be.
260. `[P1]` Business Redressal Complaint Form: batch 5–15 violations with Maps URLs, the specific clause violated, and evidence (Street View screenshots, registration records). Single unsupported reports are ignored.
261. `[P1]` "Suggest an edit" is the lighter path for obvious name stuffing. Escalate to redressal if reverted.
262. `[P1]` Log every report with date, method, target, outcome. Expect 30–50% success over 60–90 days.
263. `[P2]` Monitor your own profile weekly for hostile "Suggest an edit" attacks — competitors changing hours or marking you permanently closed. GBP notifies on some edits but not all.

## Grid rank tracking

264. `[P0]` **Never use single-point rank tracking for local. It reports a fiction.** Use Local Falcon, BrightLocal Geo Grid, Places Scout, or ProMapRanker.
265. `[P0]` Grid config by business type — dense urban storefront: 7×7 at 0.5–1 mi. Suburban storefront: 9×9 at 3–5 mi. Wide-territory SAB: 11×11 or 13×13 at 10–15 mi. The grid must extend to the edge of the territory you actually want, or you're measuring a rectangle you already win.
266. `[P0]` Point spacing: `(2 × radius) ÷ (n − 1)`. Tighter than ~0.1 mi wastes credits; wider than ~2 mi misses the ranking cliff. Pick density to capture the **transition zone** from #1 to #10 — that boundary is what you're pushing outward.
267. `[P1]` Record every scan: **ARP** (mean rank across ranked points only — flattering), **ATRP** (mean across *all* points, unranked counted as 21+ — honest), **SoLV** (% of points in the top 3). **Track ATRP and SoLV as primary KPIs.** ARP hides coverage collapse.
268. `[P1]` 5–10 keywords per location: 1 head term, 3–5 service+city, 2–3 near-me. Scan weekly, same day, **same time of day** — time consistency matters more now that open/closed state is factor #5.
269. `[P1]` Scan the top 3 competitors on the same grid and keyword set. Overlay SoLV to find the contested boundary.
270. `[P1]` **Change-attribution protocol: one variable per 14-day window.** Scan before, scan at day 14. Multi-variable changes make the grid uninterpretable.
271. `[P2]` Report in SoLV and ATRP with the heatmap image. A single-point "we rank #1" claim is unfalsifiable and untrue for 90% of the territory.

## International SEO

272. `[P0]` **Subfolder (`example.com/de/`) is the default answer** unless legal, trust, or infrastructure requires otherwise. Since GSC country targeting is gone, ccTLD is now the *only* remaining structural geo signal — but it forfeits authority consolidation entirely.
273. `[P0]` Delete any process doc referencing "set country targeting in Search Console." That report is deprecated and removed.
274. `[P0]` Pick exactly one hreflang delivery method per site: HTML `<head>` link, HTTP `Link:` header (mandatory for PDFs), or XML sitemap `<xhtml:link>`. Sitemap method is best at scale. Never mix — conflicting signals get ignored wholesale.
275. `[P0]` Bidirectional return tags. Screaming Frog → Hreflang → "Missing Return Links" = 0. This is the #1 failure mode.
276. `[P0]` Self-referencing hreflang on every page in the cluster.
277. `[P0]` Exactly one `x-default` per cluster.
278. `[P0]` Valid codes: `en-GB`, `es-MX`, `pt-BR`, `zh-Hans`. **`en-UK` is invalid** — the country code is GB. Region-only is not valid.
279. `[P0]` hreflang URLs absolute, self-canonical, 200. One pointing to a redirecting, canonicalized-away or noindexed URL voids the entire cluster.
280. `[P0]` Each page's canonical points to **itself**, not the other-language version.
281. `[P1]` `<html lang="">` matches hreflang. `dir="rtl"` for Arabic and Hebrew.
282. `[P0]` **IP-based auto-redirect is an anti-pattern** — it blocks Googlebot (crawling from US IPs) from ever seeing non-US versions. Correct pattern: serve the requested URL, show a dismissible banner suggesting the local version, remember the choice in a cookie.
283. `[P1]` Per market: local currency symbol and code, date format, number separators, phone format, address format, units, payment method logos.
284. `[P1]` Native-speaker review of every market's top 50 pages by traffic. Red flags: literal idiom translation, untranslated UI strings mixed into translated body copy, wrong formality register (tu/usted, du/Sie).
285. `[P0]` **Per-market keyword research, not translation.** The translated term is frequently not the searched term. Run Ahrefs/Semrush in the target market's database with native seed terms. Classic failures: "mobile phone" vs "Handy" (DE), "móvil" vs "celular" (ES-ES vs ES-MX).
286. `[P1]` Per-market SERP verification — layout and competitor set differ by country. Correct country database *and* device.
287. `[P1]` Separate GSC properties per market. Check Performance → Countries per property to verify each version actually surfaces where intended.
288. `[P1]` WebPageTest from a node in each target market. LCP <2.5s per market, not just per site.
289. `[P2]` Don't canonicalize across `en-US`/`en-GB`/`en-AU` regional variants — hreflang handles it. Each stays self-canonical.

## E-commerce

290. `[P0]` `Product` required: `name`, multiple absolute `image` URLs, `description`, `sku`, `offers` with `price`, `priceCurrency`, `availability`, `url`. Add `gtin`/`mpn`/`brand` — Google matches products across the web on GTIN.
291. `[P0]` `availability` as schema.org URLs (`https://schema.org/InStock`), updating in real time. Stale availability is a Merchant Center suspension cause.
292. `[P0]` `priceValidUntil` set and in the future. Expired silently kills the rich result.
293. `[P0]` **Merchant Center 2026 spec, live April 14 2026:** `[handling_cutoff_time]`, `[minimum_order_value]`, `[video_link]` (serving from June 30 2026), `[loyalty_program_label]`/`[loyalty_tier_label]` sub-attributes.
294. `[P0]` **Image minimum rises to 500×500px for `[image_link]` and `[additional_image_link]` — warnings began Apr 14 2026, enforcement Jan 31 2027.** Audit the full catalog now; non-compliant products get disabled.
295. `[P1]` Feed ↔ site schema parity on price, availability, title, image. Automated daily diff.
296. `[P0]` Faceted nav decided per facet: indexable+linkable for facets with real demand (static crawlable URL, self-canonical, unique title/H1/intro); noindex-follow for useful-but-no-demand; blocked from crawl for multi-select, sort, view toggles. If crawlable URL count exceeds ~5× SKU count, facets are exploding your crawl budget.
297. `[P0]` Facet URL hygiene: consistent parameter order, lowercase, no session IDs, no tracking params in internal links.
298. `[P1]` Variant handling — pick one pattern, never mix: (a) single product page with `ProductGroup` schema (`productGroupID`, `variesBy`, `hasVariant` array), or (b) separate self-canonical variant URLs only where variants have genuine independent demand. Half-canonicalized sets cannibalize.
299. `[P0]` Out-of-stock: **never 404 or delete.** Temporarily OOS → keep live, 200, `OutOfStock`, restock date, alternatives, back-in-stock capture. Discontinued with successor → 301. Discontinued without → 301 to parent category, or keep live with `Discontinued` if it has links. Mass 404s or redirect-everything-to-homepage = soft 404s.
300. `[P1]` Seasonal products: keep the URL permanent and repopulate each season. Accumulated authority is the whole point.
301. `[P1]` `aggregateRating` count must equal the number of reviews visible on the page. Cross-variant aggregation is fine within a GTIN family, not across genuinely different products.
302. `[P1]` Third-party review widgets (Yotpo, Trustpilot, Bazaarvoice, Okendo) must render in crawlable HTML, not JS-only in shadow DOM. Test via URL Inspection → View crawled page.
303. `[P2]` Category pages need unique intro copy, internal links to subcategories and top products, and `CollectionPage`/`ItemList` schema.
304. `[P2]` `rel=next/prev` is dead (2019). Crawlable `<a href>` pagination, self-canonical on every page.

## Enterprise governance

305. `[P0]` Named SEO owner per **template**, not per page. RACI mapping every template to an accountable human in engineering, content, and SEO.
306. `[P0]` **Template-level QA gates in CI** blocking merge on: missing/duplicate title, missing meta description, missing or multiple H1, missing canonical, noindex on a production template, broken structured data, missing hreflang return tags. Screaming Frog CLI, Sitebulb, or a Playwright suite. **A template bug ships to 100,000 pages at once — this is the highest-leverage control in enterprise SEO.**
307. `[P0]` Staging behind HTTP auth (401), not robots.txt (leaks URLs) and not noindex (risks shipping to prod).
308. `[P0]` Pre-deploy gate on every release touching templates, routing or rendering: robots.txt diff, canonical diff, redirect map validated, structured data validated, sitemap regeneration verified. A required approval step, not a suggestion.
309. `[P0]` Change-control log with date, template, page count, expected effect, owner. Without it, every fluctuation becomes an unresolvable argument.
310. `[P1]` Single version-controlled redirect map. No chains over 1 hop, no loops, no mass redirect to homepage.
311. `[P1]` Programmatic page sets clear a published quality bar before launch: minimum unique content ratio, real data backing each page, genuine value independent of search. Near-duplicate analysis at 90%.
312. `[P1]` Content inventory with keep/improve/consolidate/prune on every URL, reviewed quarterly.
313. `[P1]` Log-file analysis quarterly minimum. If over 30% of crawl budget goes to parameter URLs, faceted noise or 404s, fix crawl paths before adding content.
314. `[P1]` Sitemap governance: segmented by section, under 50k URLs and 50MB each, index at root, referenced in robots.txt, regenerated on schedule.
315. `[P1]` Rendering strategy documented and tested. Internal links must be real `<a href>`, not JS click handlers.
316. `[P1]` Alerts on robots.txt change, sitemap 404, indexed-count delta over 10%, CWV regression, structured-data error spike, 5xx rate. Routed to a channel a human reads, with a named response owner.
