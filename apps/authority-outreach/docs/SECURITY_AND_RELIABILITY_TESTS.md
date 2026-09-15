# Security and reliability tests

Covered in `test/acceptance.test.js`:

- relevant vs irrelevant / paid-looking prospects
- fabricated personalization
- suppressed contacts and cross-project duplicates
- nofollow/sponsored parsing
- JS-only links
- 429/403 UNKNOWN
- SSRF / metadata / private GPU port
- revoked permissions cancel queued sends
- budget races
- provider timeout → SEND_STATUS_UNKNOWN, no resend
- inbound prompt injection cannot raise permissions
- TEST_OWNED_SOURCE vertical workflow
- unauthorized publication blocked by kill switch

Not a substitute for an independent Phase 8 audit.
