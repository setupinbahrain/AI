# Publication verification report

Date: 2026-09-15.

## Controlled technical verification

`npm test` in `apps/authority-outreach`: 33 passing (acceptance + publish).

Proven for `owned_noticeboard`:

| Step | Result |
| --- | --- |
| Permission check | Blocked when channel paused; allowed after owner enable |
| createDraft | `DRAFT` |
| publish | Public HTML written under the data directory |
| retrieve | Adapter `getPublication` returns the HTML |
| HTTP read | Local server returned 200 with TEST disclosure and canonical link |
| duplicate prevention | Second publish skipped/idempotent; one `VERIFIED_LIVE` row |
| correction | Version 2 update changes body and records versions |
| independent edits | Update with mismatched `expectedHtml` → `INDEPENDENT_EDITS` |
| timeout | `RESULT_UNKNOWN` then reconcile to `VERIFIED_LIVE` without a second post |
| outreach pause | Does not block owned publish |
| policy revoke | Queued `PUBLISH_OWNED` jobs cancelled |

## Live production publications

| Class | Count | Notes |
| --- | --- | --- |
| OWNED_CONTENT on marketing sites | 0 new | Existing canonical pages already live; no automatic writes |
| OWNED_SOCIAL | 0 | Postly ACCOUNT_ACCESS_UNVERIFIED |
| SELF_MANAGED_PROFILE | 0 | Manual only |
| PARTNER_CONTRIBUTION | 0 | |
| INDEPENDENT_EDITORIAL | 0 | |
| SPONSORED | 0 | |
| SYNDICATED | 0 | |
| TEST | Proven in tests; not an earned backlink | |

Only `VERIFIED_LIVE` counts as live. Indexing is `UNKNOWN`.

## Actual verified hyperlinks

Test notices include a crawlable link to the live canonical hostname. Relationship: `TEST` / owned-network, not independent earned.

## Publication errors

None in the passing test run. Unsupported adapters return `NOT_SUPPORTED` rather than pretending to publish.

## What was not done

- No Facebook, LinkedIn, Medium, or production-site publishes.
- No DataForSEO live spend.
- No outreach send.
- No account registration.
