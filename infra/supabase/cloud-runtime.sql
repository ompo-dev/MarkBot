CREATE ROLE markbot_cloud_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO markbot_cloud_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO markbot_cloud_runtime;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO markbot_cloud_runtime;
REVOKE UPDATE,DELETE,TRUNCATE ON ledger,audit,proposal_events,delivery_events FROM markbot_cloud_runtime;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON pricing_parameters,projection_migrations,admin_ledger_totals FROM markbot_cloud_runtime;
DO $$ DECLARE t record; BEGIN FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP EXECUTE format('CREATE POLICY markbot_server_runtime ON public.%I FOR ALL TO markbot_cloud_runtime USING (true) WITH CHECK (true)',t.tablename); END LOOP; END $$;
INSERT INTO projection_migrations(name) VALUES('security_runtime_v1') ON CONFLICT DO NOTHING;
