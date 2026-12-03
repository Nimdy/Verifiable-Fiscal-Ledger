-- Admission state and independent witness statements.
-- These statements grant nothing. Facts are not updated here.

CREATE TABLE admissions (
  id text PRIMARY KEY,
  ledger_id text NOT NULL,
  from_position integer NOT NULL,
  through_position integer NOT NULL,
  status text NOT NULL CHECK (status IN ('opened', 'evidence-verified', 'consistent', 'signed', 'witnessed', 'published', 'rejected')),
  previous_size integer NOT NULL,
  previous_root text NOT NULL,
  previous_seq integer NOT NULL,
  root text,
  checkpoint_json text,
  witness_json text,
  rejection text,
  updated_at text NOT NULL
);

CREATE TABLE witnesses (
  id text PRIMARY KEY,
  ledger_id text NOT NULL,
  seq integer NOT NULL,
  size integer NOT NULL,
  root text NOT NULL UNIQUE,
  sig text NOT NULL,
  witness_pub text NOT NULL
);
