# Data lineage and metrics

Provider observations store provider, product, request_id, dataset observation date, fetched_at, market, language, device, coverage, cost, transformation version.

`live_api=0` on imported CSVs. `newly_observed_live_link` stays 0 unless independent verification also observed a crawlable hyperlink.

Metrics kept separate: qualified placements, referring domains, publisher orgs, independent stories, persistence, referral sessions, enquiries, qualified leads, quotations, verified payments, campaign cost.

Cost categories: api, gpu, staff, asset_production, sponsorship. Zero API spend is not a free operation.

GSC/GA4/CRM joins are UNKNOWN / PARTIAL / UNATTRIBUTED / NOT_CONNECTED until those connectors pass a current harmless verification. Organic queries are not assigned to an individual payment.
