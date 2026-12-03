-- Observer facts, relationships, and optional anchors.
-- Historical rows are inserted. Revisions are new rows. These statements grant nothing;
-- the operator creates the reader and writer roles after migration.

CREATE TABLE observations (
  id text PRIMARY KEY,
  content_sha256 text NOT NULL UNIQUE,
  dataset_id text NOT NULL,
  source_url text NOT NULL,
  retrieved_at text NOT NULL,
  document text NOT NULL,
  parser text NOT NULL
);

CREATE TABLE artifacts (
  content_sha256 text PRIMARY KEY,
  media_type text NOT NULL,
  bytes bytea NOT NULL
);

CREATE TABLE facts (
  id text PRIMARY KEY,
  natural_key text NOT NULL,
  observation_id text NOT NULL REFERENCES observations (id),
  jurisdiction_id text NOT NULL,
  fiscal_year text,
  series text NOT NULL,
  category_role text NOT NULL,
  event_type text NOT NULL,
  literal text,
  document text NOT NULL,
  canonical text NOT NULL,
  body_sha256 text NOT NULL,
  revision_of text,
  UNIQUE (natural_key, observation_id)
);

CREATE INDEX facts_browse ON facts (jurisdiction_id, fiscal_year, series, category_role);
CREATE INDEX facts_natural ON facts (natural_key);

CREATE TABLE edges (
  id text PRIMARY KEY,
  from_fact text NOT NULL,
  to_fact text NOT NULL,
  class text NOT NULL,
  flow text NOT NULL,
  note text NOT NULL,
  observation_id text NOT NULL
);

CREATE TABLE comparisons (
  id text PRIMARY KEY,
  period text NOT NULL,
  status text NOT NULL,
  left_label text NOT NULL,
  right_label text NOT NULL,
  note text NOT NULL,
  observation_id text NOT NULL
);

CREATE TABLE coverage (
  id text PRIMARY KEY,
  jurisdiction_id text NOT NULL,
  dataset_id text NOT NULL,
  note text NOT NULL,
  fetched_count integer NOT NULL,
  total_count integer,
  omitted_count integer NOT NULL
);

CREATE TABLE checkpoints (
  id text PRIMARY KEY,
  ledger_id text NOT NULL,
  root text NOT NULL UNIQUE,
  size integer NOT NULL,
  domain text NOT NULL,
  sig text NOT NULL,
  signer_pub text NOT NULL
);

CREATE TABLE anchors (
  id text PRIMARY KEY,
  chain_id text NOT NULL,
  tx_hash text NOT NULL UNIQUE,
  root text NOT NULL,
  domain text NOT NULL,
  tx_input text NOT NULL,
  status text NOT NULL CHECK (status IN ('confirmed', 'duplicate', 'reorged', 'rejected-root')),
  block_number text
);

CREATE TABLE policy_keys (
  ledger_id text NOT NULL,
  public_key text NOT NULL,
  operation text NOT NULL,
  PRIMARY KEY (ledger_id, public_key, operation)
);
