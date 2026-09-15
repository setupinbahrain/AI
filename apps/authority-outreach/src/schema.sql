PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  website TEXT NOT NULL,
  market TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS brand_truth (
  project_id TEXT PRIMARY KEY REFERENCES projects(id),
  brand TEXT NOT NULL,
  legal_entity TEXT NOT NULL,
  legal_entity_status TEXT NOT NULL,
  website TEXT NOT NULL,
  contacts_json TEXT NOT NULL,
  spokesperson TEXT,
  services_json TEXT NOT NULL,
  exclusions_json TEXT NOT NULL,
  geographic_scope TEXT NOT NULL,
  approved_claims_json TEXT NOT NULL,
  approved_profiles_json TEXT NOT NULL,
  logo_assets_json TEXT NOT NULL,
  notes TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL,
  project_ids_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS operating_state (
  id TEXT PRIMARY KEY,
  global_mode TEXT NOT NULL,
  outreach_mode TEXT NOT NULL,
  profile_mode TEXT NOT NULL,
  owned_publish_mode TEXT NOT NULL,
  spend_mode TEXT NOT NULL,
  research_mode TEXT NOT NULL,
  incident_lockdown INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS kill_switches (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  scope_id TEXT,
  control TEXT NOT NULL,
  engaged INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  engaged_at TEXT,
  engaged_by TEXT
);

CREATE TABLE IF NOT EXISTS authorizations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  campaign_id TEXT,
  authorized_by TEXT NOT NULL,
  authorized_at TEXT NOT NULL,
  expires_at TEXT,
  permitted_strategies_json TEXT NOT NULL,
  approved_assets_json TEXT NOT NULL,
  approved_claims_json TEXT NOT NULL,
  sender_account TEXT,
  recipient_eligibility_json TEXT NOT NULL,
  target_countries_json TEXT NOT NULL,
  target_languages_json TEXT NOT NULL,
  permitted_platforms_json TEXT NOT NULL,
  permitted_actions_json TEXT NOT NULL,
  max_follow_ups INTEGER NOT NULL DEFAULT 2,
  sending_limits_json TEXT NOT NULL,
  api_model_budget_usd REAL NOT NULL DEFAULT 0,
  spending_limit_usd REAL NOT NULL DEFAULT 0,
  escalation_json TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT,
  revoked_by TEXT,
  policy_version TEXT NOT NULL,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  asset_type TEXT NOT NULL,
  topic_cluster TEXT,
  country TEXT,
  language TEXT,
  status TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 0,
  readiness TEXT NOT NULL,
  outline_json TEXT,
  original_contribution TEXT,
  sources_json TEXT,
  factual_risks_json TEXT,
  maintenance_owner TEXT,
  approval_source TEXT NOT NULL DEFAULT 'seed_catalog',
  canonical_live_status TEXT,
  intended_audience TEXT,
  reader_need TEXT,
  review_date TEXT,
  review_expiry TEXT,
  content_version TEXT NOT NULL DEFAULT '1',
  media_rights TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS target_pages (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  url TEXT NOT NULL,
  primary_intent TEXT,
  topic_cluster TEXT,
  country TEXT,
  language TEXT,
  commercial_relevance TEXT,
  protected_revenue INTEGER NOT NULL DEFAULT 0,
  technical_readiness TEXT,
  content_weaknesses TEXT,
  outreach_readiness TEXT,
  UNIQUE(project_id, url)
);

CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  source_url TEXT NOT NULL,
  source_domain TEXT NOT NULL,
  publisher_org TEXT,
  target_page TEXT,
  cluster TEXT NOT NULL,
  secondary_tags_json TEXT,
  acquisition_reason TEXT NOT NULL,
  status TEXT NOT NULL,
  relationship_class TEXT,
  strategic_value INTEGER,
  value_components_json TEXT,
  evidence_confidence TEXT,
  effort_json TEXT,
  risk TEXT,
  automation_eligibility TEXT,
  priority TEXT,
  qualification_json TEXT,
  matched_asset_id TEXT,
  owner TEXT,
  next_action TEXT,
  deadline TEXT,
  test_label TEXT,
  discovered_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  publisher_org TEXT,
  role TEXT,
  email TEXT,
  source TEXT,
  relevance TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  contact_policy TEXT,
  eligibility_basis TEXT,
  suppressed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppression (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  email TEXT,
  domain TEXT,
  reason TEXT NOT NULL,
  source TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  authorization_id TEXT REFERENCES authorizations(id),
  playbook TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  mode TEXT NOT NULL,
  budget_usd REAL NOT NULL DEFAULT 0,
  spent_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  authorization_id TEXT,
  authorization_version TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  lease_until TEXT,
  status TEXT NOT NULL,
  payload_json TEXT,
  outcome_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outreach_messages (
  id TEXT PRIMARY KEY,
  job_id TEXT,
  campaign_id TEXT,
  project_id TEXT NOT NULL,
  opportunity_id TEXT,
  playbook TEXT,
  to_email TEXT,
  subject TEXT,
  body TEXT,
  evidence_json TEXT,
  send_status TEXT NOT NULL,
  provider_message_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS replies (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  opportunity_id TEXT,
  campaign_id TEXT,
  classification TEXT NOT NULL,
  raw_excerpt TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verifications (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  opportunity_id TEXT,
  source_url TEXT NOT NULL,
  target_url TEXT,
  http_status INTEGER,
  flags_json TEXT NOT NULL,
  anchor TEXT,
  rel_json TEXT,
  placement TEXT,
  relationship_class TEXT,
  factual_parity TEXT,
  snapshot_excerpt TEXT,
  observed_at TEXT NOT NULL,
  lifecycle TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS placements (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  verification_id TEXT,
  opportunity_id TEXT,
  source_url TEXT,
  target_url TEXT,
  relationship_class TEXT,
  acquisition_reason TEXT,
  test_label TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_observations (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  product TEXT NOT NULL,
  request_id TEXT,
  dataset_observation_date TEXT,
  fetched_at TEXT NOT NULL,
  market TEXT,
  language TEXT,
  device TEXT,
  coverage TEXT,
  cost_usd REAL,
  transformation_version TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  live_api INTEGER NOT NULL DEFAULT 0,
  newly_observed_live_link INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ai_observations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  model TEXT,
  search_mode TEXT,
  prompt TEXT,
  country TEXT,
  language TEXT,
  observed_at TEXT NOT NULL,
  source_urls_json TEXT,
  cited_target TEXT,
  competitor_mentions_json TEXT,
  sampling_denominator TEXT,
  brand_mention INTEGER,
  website_citation INTEGER,
  limitation TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outcomes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  placement_id TEXT,
  kind TEXT NOT NULL,
  value TEXT,
  join_quality TEXT NOT NULL,
  observed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cost_ledger (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  category TEXT NOT NULL,
  amount_usd REAL NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor TEXT,
  role TEXT,
  action TEXT NOT NULL,
  project_id TEXT,
  entity_type TEXT,
  entity_id TEXT,
  details_json TEXT,
  authorization_id TEXT
);

CREATE TABLE IF NOT EXISTS connectors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  last_verified_at TEXT,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_opp_project_status ON opportunities(project_id, status);
CREATE INDEX IF NOT EXISTS idx_supp_email ON suppression(email);
CREATE INDEX IF NOT EXISTS idx_jobs_key ON jobs(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_ver_source ON verifications(source_url);

CREATE TABLE IF NOT EXISTS publishing_policies (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  name TEXT NOT NULL,
  destination_account TEXT NOT NULL,
  adapter TEXT NOT NULL,
  permitted_paths_json TEXT NOT NULL,
  content_categories_json TEXT NOT NULL,
  approved_sources_json TEXT NOT NULL,
  permitted_actions_json TEXT NOT NULL,
  budget_usd REAL NOT NULL DEFAULT 0,
  cadence TEXT,
  disclosure_rules TEXT,
  review_conditions TEXT,
  expires_at TEXT,
  newsletter_delivery INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0,
  authorized_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS publications (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  policy_id TEXT,
  authorization_id TEXT,
  adapter TEXT NOT NULL,
  destination_account TEXT NOT NULL,
  asset_id TEXT,
  slug TEXT NOT NULL,
  adaptation TEXT NOT NULL,
  content_version TEXT NOT NULL,
  relationship_class TEXT NOT NULL,
  test_label TEXT,
  status TEXT NOT NULL,
  provider_id TEXT,
  public_url TEXT,
  title TEXT,
  body_html TEXT,
  canonical_link TEXT,
  decision TEXT,
  owner TEXT,
  next_review_at TEXT,
  idempotency_key TEXT UNIQUE,
  error TEXT,
  publisher_owner TEXT,
  account_owner TEXT,
  content_author TEXT,
  editorial_approver TEXT,
  publication_controller TEXT,
  compensation TEXT,
  relationship_to_setup TEXT,
  link_observed INTEGER,
  link_qualification TEXT,
  indexing_status TEXT NOT NULL DEFAULT 'UNKNOWN',
  submitted_html TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS publication_versions (
  id TEXT PRIMARY KEY,
  publication_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  body_html TEXT,
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mailbox_events (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  account_id TEXT,
  expected_recipient TEXT,
  correlation_id TEXT,
  status TEXT NOT NULL,
  expires_at TEXT,
  redacted_note TEXT,
  pause_reason TEXT,
  link_hosts_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS maintenance_items (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  publication_id TEXT,
  kind TEXT NOT NULL,
  reason TEXT NOT NULL,
  owner TEXT,
  due_at TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

