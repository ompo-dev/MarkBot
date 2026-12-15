ALTER TABLE users ADD COLUMN IF NOT EXISTS session_expires_at timestamptz;
WITH first_run AS (
 INSERT INTO projection_migrations(name) VALUES('local_session_expiry_v1') ON CONFLICT DO NOTHING RETURNING name
)
UPDATE users SET session_expires_at=now()+interval '7 days'
WHERE role='ADMIN' AND name='Administrador WhatsApp local' AND session_expires_at IS NULL AND EXISTS(SELECT 1 FROM first_run);
CREATE INDEX IF NOT EXISTS media_user_quota_idx ON media(user_id);
ALTER TABLE inbox ADD COLUMN IF NOT EXISTS resource_id text;
ALTER TABLE inbox ADD COLUMN IF NOT EXISTS payload_hash text;
