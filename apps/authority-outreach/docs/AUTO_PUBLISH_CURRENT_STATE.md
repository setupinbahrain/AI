# Auto-publish current state

Inspected: 2026-09-15. Sibling app `apps/authority-outreach` on `127.0.0.1:4720` `BASE_PATH=/authority`. Ranker, Local Pack Auditor, public sites, DNS, and mail were not modified.

## What is actually running

| Item | State |
| --- | --- |
| Application | Present. SQLite, Command Center, Publishing Control. |
| Global mode | `DRAFT_ONLY` by default. |
| Owned publish channel | `PAUSED` until owner enables it. Adapter is implemented. |
| Outreach send | Paused. Missing permitted sender. Does **not** block owned publishing. |
| Real publishing adapters | `owned_noticeboard` complete. Postly/WordPress/Ghost/Medium are stubs with explicit reasons. |
| Approved live campaign | None. |
| Authorized outreach sender | None. |
| DataForSEO live entitlement | Historical CSV only. Not a newly observed live link. |
| Legal-entity records | `LEGAL_ENTITY_UNVERIFIED`. Notices may link to live canonical pages; they must not invent entity names. |
| VPS deploy of this module | Not deployed. |
| Earned independent placements | Zero. |
| TEST_OWNED_SOURCE | Still available for outreach verification fixtures. |
| Canonical Oman pages | Live `/corporate-bank-account-in-oman/` and `/investor-visa-in-oman/` (200). Prototype `/oman-corporate-banking/` and `/oman-investor-visa/` are 404 and are remapped, not duplicated. |

## Prototype repairs applied

- Evidence confidence requires retrieval, not page length.
- The word "chamber" does not create editorial credibility.
- The word "setup" is not a competitor citation.
- Seed catalog rows are `approved=0` / `approval_source=seed_catalog`.
- Historical DataForSEO summaries stay research baselines, not opportunities.
- Strategic score is not publication permission.
- Pause-outgoing stops outreach and profile writes only.

## What can complete a real job now

Owned noticeboard at `/authority/published/{project}/{slug}` after:

1. Owner enables `owned_publish`.
2. Seeded publishing policy remains unrevoked.
3. An authorization includes `publish`.

That job is labelled `TEST` / `OWNED_CONTENT`. It is not an earned backlink and does not write setupinbahrain.com or setupinoman.com.

## Evidence layers (do not collapse)

| Layer | owned_noticeboard | Postly Facebook | Public websites |
| --- | --- | --- | --- |
| DOCUMENTED_CAPABILITY | yes (this app) | yes (Postly/Meta docs) | static HTML only |
| ACCOUNT_ACCESS_VERIFIED | yes (local adapter) | no | n/a for API writes |
| ADAPTER_VERIFIED | yes | checkAccount only | no |
| PUBLICATION_VERIFIED | yes in tests / local enable | no | no automatic writes |
| LONG_TERM_OUTCOME_OBSERVED | no (new) | no | existing pages already live |
