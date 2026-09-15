# Link verification spec

Independent of outreach claims.

Inspect: source URL and redirects, HTTP status, visible content, hyperlink, target URL, anchor or image alt, rel attributes, placement, robots/canonical, compensation/disclosure, factual description.

Flags stored separately: LINK_OBSERVED, VISIBLE, TARGET_CORRECT, SOURCE_ACCESSIBLE, INDEXABILITY_OBSERVED, GOOGLE_INDEXING_UNKNOWN_OR_VERIFIED, RELATIONSHIP_CLASS, FACTUAL_PARITY.

HTTP 200 is not success by itself. Canonical, schema, plain-text mention, or screenshot is not automatically a crawlable backlink. JavaScript-injected links are not treated as crawlable.

Inaccessible sources (timeout, 429, 403, 5xx) are UNKNOWN, not lost. Recheck before lifecycle change.

Do not claim Google counts a particular link.

TEST_OWNED_SOURCE placements must keep that label.
