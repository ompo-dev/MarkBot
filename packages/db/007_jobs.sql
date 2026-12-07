CREATE TABLE IF NOT EXISTS job_outbox (
 id text PRIMARY KEY, queue text NOT NULL CHECK(queue IN ('market','whatsapp')),
 kind text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz, enqueued_at timestamptz
);
CREATE INDEX IF NOT EXISTS job_outbox_pending ON job_outbox(created_at) WHERE completed_at IS NULL;
ALTER TABLE job_outbox ADD COLUMN IF NOT EXISTS batch_id text;
CREATE INDEX IF NOT EXISTS job_outbox_batch_idx ON job_outbox(batch_id) WHERE completed_at IS NULL;
CREATE INDEX IF NOT EXISTS job_outbox_queue_pending_idx ON job_outbox(queue,created_at,id) WHERE completed_at IS NULL;
CREATE INDEX IF NOT EXISTS job_outbox_claim_idx ON job_outbox(queue,created_at,id) WHERE completed_at IS NULL AND enqueued_at IS NULL AND batch_id IS NULL;
CREATE TABLE IF NOT EXISTS job_failures (
 id text PRIMARY KEY, queue text NOT NULL, kind text NOT NULL,
 attempts integer NOT NULL, error_class text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), retried_at timestamptz
);
CREATE INDEX IF NOT EXISTS campaigns_owner_created ON campaigns(advertiser_id,created_at DESC);
CREATE INDEX IF NOT EXISTS destinations_owner_created ON destinations(admin_id,created_at DESC);
CREATE INDEX IF NOT EXISTS proposals_campaign ON proposals(campaign_id);
CREATE INDEX IF NOT EXISTS ledger_account ON ledger(account);
CREATE INDEX IF NOT EXISTS payouts_admin ON payouts(admin_id,status);
