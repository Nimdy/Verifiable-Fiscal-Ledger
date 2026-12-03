-- Synchronization, change events, and an append-only leaf log.
-- These statements grant nothing. The administrator grants the reader and the writer after migration.
-- A failed sync does not delete facts. Withdrawals are new rows.

CREATE TABLE change_events (
  id text PRIMARY KEY,
  kind text NOT NULL,
  natural_key text NOT NULL,
  old_fact_id text,
  new_fact_id text,
  old_literal text,
  new_literal text,
  difference_minor text,
  effective_on text,
  observed_at text NOT NULL,
  period text,
  observation_id text,
  note text NOT NULL
);

CREATE INDEX change_events_period ON change_events (period, kind);

CREATE TABLE sync_cursors (
  source_id text PRIMARY KEY,
  cursor text,
  content_sha256 text,
  updated_at text NOT NULL
);

CREATE TABLE sync_runs (
  id text PRIMARY KEY,
  source_id text NOT NULL,
  started_at text NOT NULL,
  finished_at text,
  disposition text NOT NULL CHECK (disposition IN ('unavailable', 'unchanged', 'incomplete', 'updated', 'failed')),
  note text NOT NULL,
  fetched_count integer,
  schema_fingerprint text
);

CREATE TABLE alerts (
  id text PRIMARY KEY,
  rule_id text NOT NULL,
  created_at text NOT NULL,
  jurisdiction_id text,
  period text,
  explanation text NOT NULL,
  evidence text NOT NULL,
  status text NOT NULL
);

CREATE TABLE watchlists (
  id text PRIMARY KEY,
  jurisdiction_id text NOT NULL,
  series text,
  label text NOT NULL,
  created_at text NOT NULL
);

CREATE TABLE ledger_leaves (
  position integer PRIMARY KEY,
  fact_id text NOT NULL,
  canonical text NOT NULL,
  body_sha256 text NOT NULL
);
