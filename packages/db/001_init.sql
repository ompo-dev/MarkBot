CREATE TABLE IF NOT EXISTS users (
 id text PRIMARY KEY, phone text UNIQUE, name text NOT NULL, role text NOT NULL CHECK(role IN ('ADVERTISER','ADMIN','OPERATOR')),
 token_hash text UNIQUE NOT NULL, active boolean NOT NULL DEFAULT true, dm_opt_in boolean NOT NULL DEFAULT false,
 verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS connections (
 id text PRIMARY KEY, admin_id text NOT NULL REFERENCES users(id), identity_ref text UNIQUE NOT NULL,
 state text NOT NULL CHECK(state IN ('SIMULATED','PAUSED','REVOKED')), consent_revision integer NOT NULL DEFAULT 1,
 heartbeat_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS destinations (
 id text PRIMARY KEY, admin_id text NOT NULL REFERENCES users(id), external_id text UNIQUE NOT NULL,
 name text NOT NULL, kind text NOT NULL DEFAULT 'GROUP' CHECK(kind IN ('GROUP','COMMUNITY_SUBGROUP','COMMUNITY_ANNOUNCEMENTS','CHANNEL')),
 geo jsonb NOT NULL, category text NOT NULL, members integer NOT NULL CHECK(members > 0),
 mode text NOT NULL CHECK(mode IN ('SIMULATED','ASSISTED')), connection_id text REFERENCES connections(id),
 state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','ACTIVE','PAUSED','REVOKED')),
 consent_revision integer NOT NULL DEFAULT 1, authorized_at timestamptz, verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS destination_rules (
 id text PRIMARY KEY, destination_id text NOT NULL REFERENCES destinations(id), version integer NOT NULL,
 rules jsonb NOT NULL, iap integer NOT NULL CHECK(iap BETWEEN 0 AND 100), share_bps integer NOT NULL CHECK(share_bps BETWEEN 1000 AND 9000),
 effective_at timestamptz NOT NULL, UNIQUE(destination_id,version)
);
CREATE TABLE IF NOT EXISTS campaigns (
 id text PRIMARY KEY, advertiser_id text NOT NULL REFERENCES users(id), title text NOT NULL,
 category text NOT NULL, geo jsonb NOT NULL, desired_audience integer NOT NULL CHECK(desired_audience > 0),
 budget_cents integer NOT NULL CHECK(budget_cents > 0), scheduled_at timestamptz NOT NULL,
 mode text NOT NULL CHECK(mode IN ('SIMULATED','ASSISTED')), status text NOT NULL DEFAULT 'DRAFT',
 approved_revision_id text, quote_hash text, quote_cents integer, quote_expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS creatives (
 id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES campaigns(id), revision integer NOT NULL,
 content jsonb NOT NULL, content_hash text NOT NULL, approved_at timestamptz, approved_by text REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(campaign_id,revision)
);
CREATE TABLE IF NOT EXISTS proposals (
 id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES campaigns(id), destination_id text NOT NULL REFERENCES destinations(id),
 admin_id text NOT NULL REFERENCES users(id), revision_id text NOT NULL REFERENCES creatives(id),
 rules_id text NOT NULL REFERENCES destination_rules(id), consent_revision integer NOT NULL, connection_id text REFERENCES connections(id),
 slot_at timestamptz NOT NULL, members integer NOT NULL, gross_cents integer NOT NULL,
 share_bps integer NOT NULL, admin_cents integer NOT NULL, platform_cents integer NOT NULL,
 costs_cents integer NOT NULL, pricing_version integer NOT NULL DEFAULT 1, status text NOT NULL,
 notified_at timestamptz, expires_at timestamptz NOT NULL, hold_until timestamptz, decision_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(campaign_id,destination_id,revision_id),
 CHECK(gross_cents=admin_cents+platform_cents)
);
CREATE UNIQUE INDEX IF NOT EXISTS reserved_slot ON proposals(destination_id,slot_at)
 WHERE status IN ('HELD','PAYMENT_LOCK','BOOKED','DISPATCHING','ASSISTED_PENDING','PUBLISHED','UNCERTAIN','SETTLED','DISPUTED');
CREATE TABLE IF NOT EXISTS payments (
 id text PRIMARY KEY, campaign_id text UNIQUE NOT NULL REFERENCES campaigns(id), provider_ref text UNIQUE NOT NULL,
 amount_cents integer NOT NULL CHECK(amount_cents>0), status text NOT NULL, expires_at timestamptz NOT NULL,
 paid_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS deliveries (
 id text PRIMARY KEY, proposal_id text UNIQUE NOT NULL REFERENCES proposals(id), status text NOT NULL,
 evidence jsonb, external_id text UNIQUE, publish_at timestamptz NOT NULL, dispute_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ledger (
 id text PRIMARY KEY, proposal_id text NOT NULL REFERENCES proposals(id), account text NOT NULL, amount_cents integer NOT NULL,
 event_key text UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payouts (
 id text PRIMARY KEY, admin_id text NOT NULL REFERENCES users(id), amount_cents integer NOT NULL CHECK(amount_cents>0),
 status text NOT NULL, request_key text UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS inbox (source text NOT NULL,event_id text NOT NULL,created_at timestamptz DEFAULT now(),PRIMARY KEY(source,event_id));
CREATE TABLE IF NOT EXISTS outbox (
 id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), text text NOT NULL, kind text NOT NULL,
 proposal_id text REFERENCES proposals(id), delivered_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS conversations (
 user_id text PRIMARY KEY REFERENCES users(id), state text NOT NULL, data jsonb NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit (
 id text PRIMARY KEY, actor_id text, action text NOT NULL, resource_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS campaigns_owner ON campaigns(advertiser_id,status);
CREATE INDEX IF NOT EXISTS proposals_admin ON proposals(admin_id,status);
CREATE INDEX IF NOT EXISTS proposals_dest ON proposals(destination_id,slot_at);
CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries(status,publish_at);
CREATE INDEX IF NOT EXISTS outbox_user ON outbox(user_id,delivered_at);
CREATE TABLE IF NOT EXISTS pricing_parameters (
 version integer PRIMARY KEY, parameters jsonb NOT NULL
);
INSERT INTO pricing_parameters VALUES (1,'{"hRef":40,"qSafe":7,"fixedCents":150,"variableBps":600,"contributionCents":200}') ON CONFLICT DO NOTHING;

