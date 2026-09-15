# Content maintenance plan

Every publication row stores owner, `next_review_at` (90 days), source asset, and correction method (adapter update or external request).

## Triggers

When an approved price, policy, contact detail, or service scope changes on a live canonical page:

1. Identify publications whose `canonical_link` or approved source matches.
2. `POST /authority/api/publish/maintenance/facts-change`.
3. Apply owned-noticeboard updates that remain inside policy.
4. Queue external correction requests where the adapter cannot write.

## Queue kinds

- stale facts
- lost links
- broken destinations
- outdated media
- revoked access
- unsupported connectors

Do not publish faster than facts can be kept accurate.

## Oman / Bahrain isolation

Oman notices may only use Oman canonical sources and the mainland-service boundary. Bahrain notices may only use Bahrain sources. Confidential customer records are excluded from publishing inputs.

## Cadence

On-demand for the noticeboard. No calendar filler. No “safe backlinks per day”.

## Durability measurement

30/90/180-day persistence is recorded only for publications old enough. New items do not receive a 90-day score. Denominators: eligible, still available, removed, unknown, factually outdated.
