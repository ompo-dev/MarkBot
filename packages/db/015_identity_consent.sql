-- Preserve every existing authorization with writes scoped to each number.
ALTER TABLE self_chat_consent DROP CONSTRAINT IF EXISTS self_chat_consent_pkey;
ALTER TABLE self_chat_consent ADD CONSTRAINT self_chat_consent_pkey PRIMARY KEY(admin_id,identity_hash);
