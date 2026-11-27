CREATE TABLE IF NOT EXISTS connector_destinations (
 admin_id text NOT NULL REFERENCES users(id), identity_hash text NOT NULL, destination_key text NOT NULL,
 external_id text NOT NULL, name text NOT NULL, members integer NOT NULL CHECK(members>=0),
 kind text NOT NULL CHECK(kind IN ('GROUP','COMMUNITY','COMMUNITY_SUBGROUP','COMMUNITY_ANNOUNCEMENTS','CHANNEL')),
 selected_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(admin_id,identity_hash,destination_key),
 UNIQUE(admin_id,identity_hash,external_id)
);
ALTER TABLE self_chat_receipts ADD COLUMN IF NOT EXISTS transport_id text;
ALTER TABLE self_chat_receipts ADD COLUMN IF NOT EXISTS transport_status integer;
ALTER TABLE self_chat_consent ADD COLUMN IF NOT EXISTS native_buttons boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS self_chat_transport_idx ON self_chat_receipts(admin_id,identity_hash,transport_id);
CREATE TABLE IF NOT EXISTS connector_lab_deliveries (
 admin_id text NOT NULL REFERENCES users(id), identity_hash text NOT NULL, request_id text NOT NULL,
 destination_key text NOT NULL, transport_id text NOT NULL UNIQUE,
 state text NOT NULL CHECK(state IN ('CLAIMED','SUBMITTED','UNCERTAIN')), transport_status integer,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(admin_id,request_id)
);

