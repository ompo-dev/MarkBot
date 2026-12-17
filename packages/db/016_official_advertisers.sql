-- A verified official-chat customer has one advertiser identity independently
-- of whether they have granted the app access to their own WhatsApp groups.
CREATE TABLE IF NOT EXISTS official_advertiser_identities (
 phone_digest text PRIMARY KEY,
 virtual_admin_id text NOT NULL UNIQUE REFERENCES users(id),
 advertiser_id text NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 linked_at timestamptz
);
-- Supabase Data API roles receive no access to private phone digests.
ALTER TABLE official_advertiser_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON official_advertiser_identities FROM PUBLIC;
-- Direct Postgres runtime accounts require an explicit RLS policy, while
-- Supabase anon/authenticated Data API accounts get no access.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
  REVOKE ALL ON official_advertiser_identities FROM anon;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
  REVOKE ALL ON official_advertiser_identities FROM authenticated;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='markbot_runtime') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON official_advertiser_identities TO markbot_runtime;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename='official_advertiser_identities' AND policyname='markbot_runtime_private') THEN
   CREATE POLICY markbot_runtime_private ON official_advertiser_identities FOR ALL TO markbot_runtime USING (true) WITH CHECK (true);
  END IF;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='markbot_readonly') THEN
  GRANT SELECT ON official_advertiser_identities TO markbot_readonly;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename='official_advertiser_identities' AND policyname='markbot_readonly_private') THEN
   CREATE POLICY markbot_readonly_private ON official_advertiser_identities FOR SELECT TO markbot_readonly USING (true);
  END IF;
 END IF;
END $$;
-- A verified browser login and an official-chat session may both use the same
-- advertiser. Admin access is still scoped to the individual admin_id.
ALTER TABLE ai_advertiser_profiles DROP CONSTRAINT IF EXISTS ai_advertiser_profiles_advertiser_id_key;
CREATE INDEX IF NOT EXISTS advertiser_profiles_advertiser_idx ON ai_advertiser_profiles(advertiser_id);
