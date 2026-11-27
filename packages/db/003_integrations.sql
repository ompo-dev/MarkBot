CREATE TABLE IF NOT EXISTS payment_provider_charges (
 payment_id text PRIMARY KEY REFERENCES payments(id), provider text NOT NULL, external_id text UNIQUE,
 state text NOT NULL CHECK(state IN ('CREATING','CREATED','UNCERTAIN','CONFIRMED')), payload jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dm_receipts (
 message_id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id),
 state text NOT NULL CHECK(state IN ('PROCESSING','REPLIED','UNCERTAIN')), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS executor_journal (
 delivery_id text PRIMARY KEY REFERENCES deliveries(id), state text NOT NULL CHECK(state IN ('CLAIMED','SIMULATED','UNCERTAIN')),
 updated_at timestamptz NOT NULL DEFAULT now()
);

