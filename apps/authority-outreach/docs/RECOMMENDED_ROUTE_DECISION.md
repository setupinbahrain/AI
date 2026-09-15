# Recommended route decision

Last verified: 2026-09-15.

## What can operate automatically now

**Owned noticeboard inside Authority OS**, after one-time owner enable of the `owned_publish` channel.

That is the only route that currently passes all three gates:

- Permission: Setup owns the destination; seeded policy; no third-party ToS.
- Reliability: adapter implements checkAccount, checkPermissions, validatePayload, createDraft, publish, getPublication, updatePublication, unpublish; timeout → `RESULT_UNKNOWN` then reconcile; duplicates blocked.
- Business value: points readers at live canonical Bahrain/Oman pages without inventing fees or entities.

It publishes `TEST` / `OWNED_CONTENT` notices. It does **not** write the public marketing sites.

## What needs one-time setup

1. Owner `POST /authority/api/publish/channel` `{ "channel": "owned_publish", "mode": "ENABLED" }`.
2. Keep the seeded publishing policy (or replace it with a signed policy that names destination accounts, categories, expiry).
3. Keep an authorization whose `permitted_actions` include `publish`.
4. Optional later: Postly token + Facebook Page admin proof, then extend the Postly adapter. Until then it is `ACCOUNT_ACCESS_UNVERIFIED`, not “adapter missing”.
5. Dedicated activation mailbox if any third-party OAuth is started. Not the customer/invoice inbox.

## What needs recurring editorial approval

- Independent editorial pitches.
- Partner articles.
- Chamber/government profile wording.
- Any new regulated claim (prices, eligibility, legal entity, visas) that is not already on an approved live canonical page.
- Newsletter delivery (separate from content publication).

## What should never be automated

- PBN, profile farms, paid undisclosed ranking links, Reddit/dev-community spam.
- Medium via unofficial browser automation.
- WordPress migration of static sites solely to obtain REST.
- Government-form bots.
- Creating satellite sites to manufacture links.
- Blind retries after a possible publication (`RESULT_UNKNOWN` must reconcile).
- Storing OTPs in logs, drafts, or model prompts.

## What each selected route genuinely achieves

| Route | Achieves | Does not achieve |
| --- | --- | --- |
| Owned noticeboard | Authorized, correctable, verified TEST/owned notices with a real URL | Rankings, AI citations, earned backlinks |
| Static public sites | Canonical answers for real searchers | Automatic publishing |
| Postly Facebook (later) | Owned social distribution to existing followers | Independent editorial endorsement |
| GBP / chamber profiles (manual) | Accurate identity where the company qualifies | Article-scale SEO |
| Partner/editorial (manual) | Audience that is not already ours | Guaranteed links or indexation |

## Best immediate route

Owned noticeboard.

## Best repeatable external distribution route

Postly → Facebook Page **once account access is verified**. Not adopted automatically.

## Best legitimate profile route

Google Business Profile and genuine chamber/government listings, **manual**, only for entities Setup actually operates.

## Best longer-term editorial relationship route

Named partner or trade editor with a written contribution process. No automatic route exists today.

## Where no suitable automatic route exists

Independent editorial, Medium, WordPress/Ghost, Postiz, LinkedIn articles/newsletters, syndication networks.

## Maintaining it will cost

- Owned noticeboard: staff review of facts when live pages change; near-zero API cost.
- Postly later: subscription + token rotation + caption review.
- Profiles/editorial: human time; do not publish faster than facts can be corrected.

## Three gates (summary)

Passing an API gate does not compensate for failing the audience gate. Developer platforms are not formation advertising venues.
