# Architecture

Sibling application. It does not modify Ranker, Local Pack Auditor, CRM, or the Bahrain/Oman public websites.

## Boundary

- New Node 22 process, default `127.0.0.1:4720`, `BASE_PATH=/authority`.
- Own SQLite file (`data/authority.sqlite`).
- Own Command Center UI.
- Ranker remains on `:3001`. Auditor remains on `:4710` `/local-auditor`.

## Runtime

- Relational SQLite: opportunities, authorizations, jobs, verifications, audit.
- In-process job table with idempotency keys (no Redis required).
- GPU, Qdrant, SMTP, and DataForSEO live calls are optional connectors and stay off until separately enabled.
- Deterministic code owns permissions, budgets, URL safety, scoring math, and verification flags.
- Model output is never treated as permission.

## Default operating state

`DRAFT_ONLY` globally. Outreach, profile submission, owned-site publishing, and spending kill switches are engaged. Research may run.

## Projects

`proj_bahrain` → https://setupinbahrain.com/  
`proj_oman` → https://setupinoman.com/  

Legal entities are stored as `LEGAL_ENTITY_UNVERIFIED` and are not inferred from brand names. Oman mainland-service boundary is preserved.

## Integration

Copy or HTTP-call Ranker DataForSEO; do not import Ranker from disk. Do not share Ranker JWTs by reading `JWT_SECRET`. A later HMAC gate cookie (`Path=/authority`) can be added without editing Ranker if operators accept a second login.
