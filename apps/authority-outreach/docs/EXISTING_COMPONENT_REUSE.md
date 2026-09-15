# Existing component reuse

Inspected on VPS `srv421255.hstgr.cloud` (read-only). Existing apps were not modified.

| Component | Location | Reuse in this app | Status |
|---|---|---|---|
| DataForSEO client | Ranker `services/dataforseo.js` | Copied contract only. Live posts disabled (`DATAFORSEO_LIVE` unset). Historical wave05 CSVs imported. | HISTORICAL_ONLY |
| Ranker backlink HTTP | `GET /api/backlinks/:projectId` | Documented; not called automatically | NOT_WIRED |
| Ranker auth/TOTP | `routes/auth.js` | Not reused. Independent OWNER role header for this module. | SEPARATE |
| Auditor gate cookie | `lp_auditor_session` | Pattern documented; new cookie would be `Path=/authority` | NOT_IMPLEMENTED |
| GSC / GA4 | Ranker `services/google.js` | Tokens not shared | NOT_CONNECTED |
| Auditor SMTP/Zoho | auditor `src/notifications/email.js` | Not used for outreach. Zoho notification mail is not a promotional sender. | CONNECTOR_NOT_READY |
| Qdrant | Auditor RAG collections | New collection required before use | OPTIONAL_NOT_WIRED |
| GPU gateway | `127.0.0.1:19090` | Optional drafts only. Outage must not affect websites or customer email. | OPTIONAL |
| Semrush | stopped `semrush-intelligence` | Read-only historical stub. No new Semrush dependency. | HISTORICAL_DATA_ONLY |
| CRM | FastAPI `:8000` | Missing CRM does not block research | NOT_CONNECTED |
| Blog writer | `local-pack-auditor` | Untouched | NOT_MODIFIED |
| Public websites | setupinbahrain.com / setupinoman.com | Read and propose only | NO_PUBLIC_CHANGES |

Ranker DataForSEO wrappers actually used in production: `/backlinks/backlinks/live`, `/backlinks/summary/live`, SERP organic live, Labs competitors/domain intersection, on-page task_post. Account flags historically accessible: AI_OPTIMIZATION, GOOGLE_TRENDS, BUSINESS_DATA. Those flags are **historical observations**, not a current harmless verification from this app.
