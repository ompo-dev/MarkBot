CREATE OR REPLACE FUNCTION markbot_proposal_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO proposal_events(id,proposal_id,previous_status,next_status,reason,occurred_at,event_key)
      VALUES(gen_random_uuid()::text,NEW.id,NULL,NEW.status,'STATE_CREATED',now(),gen_random_uuid()::text);
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO proposal_events(id,proposal_id,previous_status,next_status,reason,occurred_at,event_key)
      VALUES(gen_random_uuid()::text,NEW.id,OLD.status,NEW.status,'STATE_TRANSITION',now(),gen_random_uuid()::text);
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION markbot_delivery_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO delivery_events(id,delivery_id,event_key,kind,occurred_at,evidence)
      VALUES(gen_random_uuid()::text,NEW.id,gen_random_uuid()::text,NEW.status,now(),NEW.evidence);
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO delivery_events(id,delivery_id,event_key,kind,occurred_at,evidence)
      VALUES(gen_random_uuid()::text,NEW.id,gen_random_uuid()::text,NEW.status,now(),NEW.evidence);
  END IF;
  IF NEW.status='PUBLISHED' THEN
    INSERT INTO audience_snapshots(id,proposal_id,members,stage,captured_at)
      SELECT gen_random_uuid()::text,p.id,d.members,'PUBLICATION',now()
      FROM proposals p JOIN destinations d ON d.id=p.destination_id WHERE p.id=NEW.proposal_id
      ON CONFLICT(proposal_id,stage) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS markbot_proposal_history_trigger ON proposals;
CREATE TRIGGER markbot_proposal_history_trigger AFTER INSERT OR UPDATE OF status ON proposals FOR EACH ROW EXECUTE FUNCTION markbot_proposal_history();
DROP TRIGGER IF EXISTS markbot_delivery_history_trigger ON deliveries;
CREATE TRIGGER markbot_delivery_history_trigger AFTER INSERT OR UPDATE OF status ON deliveries FOR EACH ROW EXECUTE FUNCTION markbot_delivery_history();
