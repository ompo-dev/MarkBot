INSERT INTO pricing_parameters(version,parameters) VALUES(2,'{"baseCentsPerThousand":15000,"maxPremiumBps":7000,"weights":{"geo":3000,"category":2000,"scarcity":2000,"time":1500,"urgency":1000,"complexity":500},"fixedCents":150,"variableBps":600,"contributionCents":200}') ON CONFLICT DO NOTHING;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS pricing_snapshot jsonb;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS expired_at timestamptz;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS pricing_version integer NOT NULL DEFAULT 1 REFERENCES pricing_parameters(version);
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS approval_deadline timestamptz;
UPDATE proposals SET approval_deadline=LEAST(expires_at,slot_at-interval '6 hours') WHERE approval_deadline IS NULL;
CREATE TABLE IF NOT EXISTS proposal_events (
 id text PRIMARY KEY, proposal_id text NOT NULL REFERENCES proposals(id), actor_id text REFERENCES users(id),
 previous_status text, next_status text NOT NULL, reason text NOT NULL, occurred_at timestamptz NOT NULL,
 event_key text UNIQUE NOT NULL
);
CREATE INDEX IF NOT EXISTS proposal_events_proposal_idx ON proposal_events(proposal_id,occurred_at);
CREATE TABLE IF NOT EXISTS approval_message_refs (
 id text PRIMARY KEY, proposal_id text NOT NULL REFERENCES proposals(id), outbox_id text NOT NULL REFERENCES outbox(id),
 admin_id text NOT NULL REFERENCES users(id), identity_hash text NOT NULL, transport_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('APPROVAL','MEDIA')), sent_at timestamptz NOT NULL DEFAULT now(),
 revoke_state text NOT NULL DEFAULT 'PENDING' CHECK(revoke_state IN ('PENDING','CLAIMED','SUBMITTED','UNCERTAIN','WINDOW_CLOSED')),
 revoke_attempt_at timestamptz, revoke_submitted_at timestamptz,
 UNIQUE(admin_id,identity_hash,transport_id)
);
CREATE INDEX IF NOT EXISTS approval_message_refs_pending_idx ON approval_message_refs(admin_id,identity_hash,revoke_state);
CREATE TABLE IF NOT EXISTS campaign_windows (
 id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES campaigns(id), starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 timezone text NOT NULL DEFAULT 'America/Sao_Paulo', CHECK(ends_at>starts_at), UNIQUE(campaign_id,starts_at,ends_at)
);
CREATE TABLE IF NOT EXISTS delivery_events (
 id text PRIMARY KEY, delivery_id text NOT NULL REFERENCES deliveries(id), event_key text NOT NULL UNIQUE,
 kind text NOT NULL, occurred_at timestamptz NOT NULL, evidence jsonb
);
CREATE TABLE IF NOT EXISTS audience_snapshots (
 id text PRIMARY KEY, proposal_id text NOT NULL REFERENCES proposals(id), members integer NOT NULL CHECK(members>=0),
 stage text NOT NULL CHECK(stage IN ('OFFER','PUBLICATION')), captured_at timestamptz NOT NULL, UNIQUE(proposal_id,stage)
);
CREATE TABLE IF NOT EXISTS tracking_links (
 id text PRIMARY KEY, delivery_id text NOT NULL REFERENCES deliveries(id), action_index integer NOT NULL CHECK(action_index>=0),
 target_url text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(delivery_id,action_index)
);
CREATE TABLE IF NOT EXISTS metric_events (
 id text PRIMARY KEY, delivery_id text NOT NULL REFERENCES deliveries(id), event_key text NOT NULL UNIQUE,
 kind text NOT NULL CHECK(kind IN ('CLICK','CONVERSION','IMPRESSION')), source text NOT NULL,
 occurred_at timestamptz NOT NULL, value_cents integer CHECK(value_cents>=0)
);
ALTER TABLE metric_events ADD COLUMN IF NOT EXISTS tracking_link_id text REFERENCES tracking_links(id);
ALTER TABLE metric_events ADD COLUMN IF NOT EXISTS attributed_click_id text REFERENCES metric_events(id);
CREATE INDEX IF NOT EXISTS metric_events_delivery_idx ON metric_events(delivery_id,kind);
