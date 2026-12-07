CREATE TABLE IF NOT EXISTS command_receipts (
  actor_id text NOT NULL REFERENCES users(id),
  request_key varchar(128) NOT NULL,
  command_name text NOT NULL,
  fingerprint char(64) NOT NULL,
  state text NOT NULL CHECK (state IN ('RUNNING','SUCCEEDED','REJECTED','UNCERTAIN')),
  result jsonb,
  error_code text,
  error_status integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  PRIMARY KEY (actor_id, request_key)
);
CREATE INDEX IF NOT EXISTS command_receipts_state_idx ON command_receipts(state,created_at);
