CREATE TABLE IF NOT EXISTS self_chat_consent (
 admin_id text PRIMARY KEY REFERENCES users(id), identity_hash text NOT NULL, enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS self_chat_receipts (
 admin_id text NOT NULL REFERENCES users(id), identity_hash text NOT NULL, event_id text NOT NULL,
 direction text NOT NULL CHECK(direction IN ('IN','OUT')), state text NOT NULL CHECK(state IN ('CLAIMED','SENT','UNCERTAIN','PROCESSED')),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(admin_id,identity_hash,event_id,direction)
);

