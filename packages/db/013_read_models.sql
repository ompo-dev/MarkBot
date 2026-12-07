-- Read projection, not the authority for payout authorization.
CREATE TABLE IF NOT EXISTS admin_ledger_totals (
 account text NOT NULL, shard text NOT NULL, amount_cents bigint NOT NULL,
 PRIMARY KEY(account,shard)
);
CREATE TABLE IF NOT EXISTS projection_migrations (name text PRIMARY KEY);
WITH first_run AS (INSERT INTO projection_migrations(name) VALUES('admin_ledger_totals_v1') ON CONFLICT DO NOTHING RETURNING name)
INSERT INTO admin_ledger_totals(account,shard,amount_cents)
SELECT l.account,p.destination_id,sum(l.amount_cents) FROM ledger l JOIN proposals p ON p.id=l.proposal_id WHERE l.account LIKE 'ADMIN:%' AND EXISTS(SELECT 1 FROM first_run) GROUP BY 1,2
ON CONFLICT(account,shard) DO UPDATE SET amount_cents=excluded.amount_cents;
CREATE OR REPLACE FUNCTION markbot_admin_ledger_projection() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP IN ('UPDATE','DELETE') THEN
  IF OLD.account LIKE 'ADMIN:%' THEN
   INSERT INTO admin_ledger_totals(account,shard,amount_cents) VALUES(OLD.account,(SELECT destination_id FROM proposals WHERE id=OLD.proposal_id),-OLD.amount_cents::bigint)
   ON CONFLICT(account,shard) DO UPDATE SET amount_cents=admin_ledger_totals.amount_cents+excluded.amount_cents;
  END IF;
 END IF;
 IF TG_OP IN ('INSERT','UPDATE') THEN
  IF NEW.account LIKE 'ADMIN:%' THEN
   INSERT INTO admin_ledger_totals(account,shard,amount_cents) VALUES(NEW.account,(SELECT destination_id FROM proposals WHERE id=NEW.proposal_id),NEW.amount_cents)
   ON CONFLICT(account,shard) DO UPDATE SET amount_cents=admin_ledger_totals.amount_cents+excluded.amount_cents;
  END IF;
 END IF;
 RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS markbot_admin_ledger_projection_trigger ON ledger;
CREATE TRIGGER markbot_admin_ledger_projection_trigger AFTER INSERT OR UPDATE OR DELETE ON ledger FOR EACH ROW EXECUTE FUNCTION markbot_admin_ledger_projection();
-- Live availability remains transactionally maintained by PostgreSQL indexes.
CREATE INDEX IF NOT EXISTS proposals_live_availability_idx ON proposals(destination_id,slot_at) WHERE status IN ('HELD','PAYMENT_LOCK','BOOKED','DISPATCHING','ASSISTED_PENDING','PUBLISHED','UNCERTAIN','SETTLED','DISPUTED');
CREATE INDEX IF NOT EXISTS proposals_offer_availability_idx ON proposals(campaign_id,destination_id,slot_at,expires_at) WHERE status='OFFERED';
CREATE INDEX IF NOT EXISTS deliveries_settlement_due_idx ON deliveries(dispute_until) WHERE status='PUBLISHED';
