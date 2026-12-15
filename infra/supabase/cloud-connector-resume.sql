ALTER TABLE public.cloud_connector_sessions ADD COLUMN IF NOT EXISTS resume_enabled boolean NOT NULL DEFAULT true;
