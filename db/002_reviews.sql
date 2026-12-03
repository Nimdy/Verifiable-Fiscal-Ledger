CREATE TABLE reviews (
  id text PRIMARY KEY,
  anomaly_id text NOT NULL,
  explanation text NOT NULL,
  determination text NOT NULL CHECK (determination = 'investigation-lead')
);
