# Activation mailbox security

Use a dedicated mailbox such as `platforms@setupinbahrain.com` (example only; not created by this change) for **approved platform activation**.

Do not use customer correspondence, invoices, or a personal inbox.

## What the app will process

Only messages tied to an application-initiated transaction for an explicitly approved platform and account.

`POST /authority/api/publish/mailbox/activation` validates:

- expected recipient
- expected platform
- provider-authenticated evidence (`providerAuthenticated`)
- transaction/challenge correlation (`correlationId` === `initiatedTransactionId`)
- message time
- expiry
- link hosts against an allowlist for that platform

A matching From address alone is insufficient.

## What is stored

Mailbox rows store status, platform, correlation id, link hosts, and a redacted note. They do **not** store:

- OTP codes
- activation tokens
- raw email bodies
- query strings containing secrets

Tokens are not returned to callers (`token: null`, `storeOtp: false`) and must not be placed in LLM prompts, drafts, analytics, ordinary logs, or long-term storage.

## Link handling

`followLinks` is always false. Links and attachments are untrusted. Unexpected domains pause the flow.

## Hard pauses

The ingest path pauses on CAPTCHA, new contractual acceptance, payment, identity documentation, unexpected domains, or recovery/security-setting changes.

## Scope

Existing account activation permission is not permission to create unlimited new accounts. Account creation, publishing, outreach, and spending remain separate kill switches.
