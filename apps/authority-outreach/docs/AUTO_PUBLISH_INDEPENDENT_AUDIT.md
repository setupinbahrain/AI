# Auto-publish independent audit

Status: **SOFTWARE_VERIFIED_FOR_OWNED_NOTICEBOARD**. Not an earned-media program. No 9.5/10 score.

## Findings

1. The previous prototype could treat page length, the word “chamber”, the word “setup”, seed `approved` flags, and historical DataForSEO summaries as if they were publication-ready. Those shortcuts are removed and tested.
2. The only complete automatic route is the owned noticeboard. That is a legitimate owned/TEST destination, not an independent endorsement.
3. Postly, WordPress, Ghost, Medium, LinkedIn, and GBP are documented. They are not working integrations. The UI separates owner-authorization blockers from adapter-not-implemented blockers.
4. Pause-outgoing no longer sets global `PAUSED`, so missing email permission does not freeze owned publishing.
5. Newsletter delivery defaults false. A noticeboard publish cannot email subscribers.
6. Mailbox ingest refuses uncorrelated activation mail and does not persist OTPs.
7. Legal entities remain unverified. The system must not invent them.
8. No VPS deployment of this module. A platform outage here cannot take down Ranker or the public sites because this process is separate.
9. Business outcomes (qualified visits, enquiries) are `NOT_CONNECTED`.
10. Long-term SEO/AEO results are unknown and must not be claimed from a successful TEST publish.

## Residual risks

- Owner enable is still required; a paused channel looks like “nothing publishes” unless the Publishing Control view is read.
- A future Postly token in the environment must not be treated as Facebook posting permission until `checkAccount` and remaining methods are verified.
- Static marketing sites remain manually maintained; stale fees there will also stale noticeboard links.

## Not audited

Live Meta/LinkedIn/Google API traffic, independent editorial relationships, CRM attribution.
