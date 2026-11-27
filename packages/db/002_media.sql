CREATE TABLE IF NOT EXISTS media (
 ref text NOT NULL, user_id text NOT NULL REFERENCES users(id), kind text NOT NULL CHECK(kind IN ('IMAGE','VIDEO')),
 mime text NOT NULL, bytes integer NOT NULL, created_at timestamptz DEFAULT now(), PRIMARY KEY(ref,user_id)
);

