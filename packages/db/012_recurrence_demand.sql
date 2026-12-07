CREATE TABLE IF NOT EXISTS campaign_occurrences (
 id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES campaigns(id),
 slot_at timestamptz NOT NULL, budget_cents integer NOT NULL CHECK(budget_cents>0),
 UNIQUE(campaign_id,slot_at)
);
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS occurrence_id text REFERENCES campaign_occurrences(id);
ALTER TABLE proposals DROP CONSTRAINT IF EXISTS proposals_campaign_id_destination_id_revision_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS proposals_campaign_destination_revision_slot ON proposals(campaign_id,destination_id,revision_id,slot_at);
CREATE INDEX IF NOT EXISTS campaigns_demand_idx ON campaigns(mode,category,scheduled_at);
ALTER TABLE destinations ADD COLUMN IF NOT EXISTS geo_match jsonb;
CREATE INDEX IF NOT EXISTS destinations_geo_match_idx ON destinations USING gin(geo_match jsonb_path_ops) WHERE state='ACTIVE';
CREATE INDEX IF NOT EXISTS destinations_active_mode_idx ON destinations(mode) WHERE state='ACTIVE';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS geo_match jsonb;
CREATE INDEX IF NOT EXISTS campaigns_geo_match_idx ON campaigns USING gin(geo_match jsonb_path_ops);
CREATE INDEX IF NOT EXISTS proposals_campaign_status_idx ON proposals(campaign_id,status);
CREATE INDEX IF NOT EXISTS proposals_open_hold_idx ON proposals(campaign_id,hold_until) WHERE status='HELD';
CREATE INDEX IF NOT EXISTS proposals_offered_expiry_idx ON proposals(expires_at) WHERE status='OFFERED';
CREATE INDEX IF NOT EXISTS proposals_held_expiry_idx ON proposals(hold_until) WHERE status='HELD';
CREATE INDEX IF NOT EXISTS outbox_user_created_idx ON outbox(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS campaigns_waiting_idx ON campaigns(id) WHERE status IN ('WAIT_ADMIN','QUOTE_READY');
CREATE INDEX IF NOT EXISTS destinations_geo_legacy_idx ON destinations(mode) WHERE state='ACTIVE' AND geo_match IS NULL;
CREATE INDEX IF NOT EXISTS campaigns_observed_demand_idx ON campaigns(mode,category,scheduled_at,created_at) WHERE status IN ('WAIT_ADMIN','QUOTE_READY','WAIT_PAYMENT','SCHEDULED','COMPLETED');
