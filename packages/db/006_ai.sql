CREATE TABLE IF NOT EXISTS ai_self_sessions (
 admin_id text NOT NULL REFERENCES users(id), identity_hash text NOT NULL,
 history jsonb NOT NULL DEFAULT '[]', last_reply_id text, pending jsonb, pending_code text,
 expires_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(admin_id,identity_hash)
);
CREATE TABLE IF NOT EXISTS ai_advertiser_profiles (
 admin_id text PRIMARY KEY REFERENCES users(id), advertiser_id text UNIQUE NOT NULL REFERENCES users(id)
);
ALTER TABLE ai_self_sessions ADD COLUMN IF NOT EXISTS draft jsonb;
ALTER TABLE ai_self_sessions ADD COLUMN IF NOT EXISTS flow_role text CHECK(flow_role IN ('ADMIN','ADVERTISER'));
ALTER TABLE ai_self_sessions ADD COLUMN IF NOT EXISTS active_campaign_id text;
ALTER TABLE ai_self_sessions ADD COLUMN IF NOT EXISTS flow_step text;
ALTER TABLE ai_self_sessions ADD COLUMN IF NOT EXISTS flow_context jsonb;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS target_destination_id text REFERENCES destinations(id);
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS maximize_budget boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS ai_checkout_intents (
 campaign_id text PRIMARY KEY REFERENCES campaigns(id), admin_id text NOT NULL REFERENCES users(id),
 identity_hash text NOT NULL, max_cents integer NOT NULL CHECK(max_cents>0),
 state text NOT NULL DEFAULT 'WAITING' CHECK(state IN ('WAITING','CLAIMED','SENT','UNCERTAIN')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_self_menus (
 admin_id text NOT NULL REFERENCES users(id), identity_hash text NOT NULL,
 message_id text NOT NULL, choices jsonb NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
 PRIMARY KEY(admin_id,identity_hash,message_id)
);
ALTER TABLE ai_checkout_intents ADD COLUMN IF NOT EXISTS upfront boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS upfront boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS local_demo boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS unallocated_cents integer NOT NULL DEFAULT 0 CHECK(unallocated_cents>=0);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS unused_refund_cents integer NOT NULL DEFAULT 0 CHECK(unused_refund_cents>=0);
CREATE TABLE IF NOT EXISTS admin_pix_settings (
 admin_id text PRIMARY KEY REFERENCES users(id), sealed_key text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_self_events (
 admin_id text NOT NULL REFERENCES users(id), identity_hash text NOT NULL, event_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(admin_id,identity_hash,event_id)
);
CREATE TABLE IF NOT EXISTS ai_flow_preferences (
 admin_id text NOT NULL REFERENCES users(id), identity_hash text NOT NULL,
 enabled boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(admin_id,identity_hash)
);

