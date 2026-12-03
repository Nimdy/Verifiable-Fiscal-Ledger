CREATE TABLE journals (
  id text PRIMARY KEY,
  ledger_id text NOT NULL,
  body_sha256 text NOT NULL,
  canonical text NOT NULL,
  proposal_sig text NOT NULL,
  proposal_pub text NOT NULL,
  acceptance_sig text NOT NULL,
  acceptance_pub text NOT NULL
);

CREATE TABLE idempotency (
  idempotency_key text PRIMARY KEY,
  body_sha256 text NOT NULL,
  journal_id text NOT NULL
);

CREATE TABLE log_leaves (
  position integer PRIMARY KEY,
  body_sha256 text NOT NULL,
  payload bytea NOT NULL
);

CREATE INDEX journals_ledger ON journals (ledger_id);
CREATE INDEX leaves_hash ON log_leaves (body_sha256);
