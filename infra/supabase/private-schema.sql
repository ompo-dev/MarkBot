-- Apply after the 14 packages/db migrations on the dedicated MarkBot project.
-- No client-facing access: the application authorizes requests at its API.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.markbot_admin_ledger_projection(), public.markbot_proposal_history(), public.markbot_delivery_history() FROM anon, authenticated, PUBLIC;
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
 END LOOP;
END $$;
