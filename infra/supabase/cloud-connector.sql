CREATE TABLE IF NOT EXISTS public.cloud_connector_sessions (
 owner_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 connection_id text NOT NULL,
 sealed text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,connection_id)
);
ALTER TABLE public.cloud_connector_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cloud_connector_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cloud_connector_sessions TO markbot_cloud_runtime;
CREATE POLICY markbot_server_runtime ON public.cloud_connector_sessions FOR ALL TO markbot_cloud_runtime USING (true) WITH CHECK (true);
