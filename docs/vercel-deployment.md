# MarkBot — GitHub / Vercel

Vercel project `markbot`, linked to `ompo-dev/MarkBot`, production branch `main`.
Native Git integration deploys pushes; GitHub Actions validates types, tests, secret policy,
dependency audit, static output and container scans. Vercel repeats type checking and tests
before building the web bundle. No Vercel personal token is needed in GitHub Actions.

The same Next.js App Router deployment serves the existing compiled React UI at /,
and mounts the Elysia API at /v1/[...path] and /health. Local Bun/Docker execution remains
supported. The cloud adapter refuses an embedded database, requires managed schema
and Redis, and uses an explicit cloud-sandbox mode. The single MarkBot daemon defined
in vercel.json owns the existing Baileys connection service and both BullMQ consumers.
Next.js forwards bounded, encrypted requests and responses over the existing Redis
instance; an exclusive renewable lease prevents overlapping socket owners during rollout.
Browser onboarding uses an HttpOnly Secure SameSite=Strict cookie. Until the socket
verifies a WhatsApp identity the user is inactive and can only access its own pairing
status, QR, start or cancel; normal APIs continue to require authorization.
The daemon persists encrypted session blobs in cloud_connector_sessions, preserves
connection IDs and respects explicit pause state on restart. Apply cloud-connector.sql
and cloud-connector-resume.sql to the correct Supabase project before enabling the daemon.
MARKBOT_CLOUD_KEY is a server-only 32-byte random hex secret; separate HKDF keys encrypt
transport envelopes and session state. Do not print, commit or rotate this key without
a planned re-encryption or re-pairing procedure. Back up the key securely.
Real payment webhooks, filesystem media upload and incoming WhatsApp media ingestion
remain disabled until a durable media vault and commercial release gates are validated.
The daemon is a lab/sandbox connector, not evidence of commercial readiness. Browser
sessions expire after seven days; cross-browser account recovery is not yet implemented.
Redis integration must supply `REDIS_URL` to server-side execution; never bundle it in JS.
Supabase project `MarkBot` (São Paulo, ref `eziepnxodzirzomzpjit`) has all 14 schema migrations applied in dependency order, including the late transition triggers. The cloud hardening SQL in `infra/supabase/private-schema.sql` was applied in the same migration. Verification: 44 tables, all 44 RLS-enabled, no anon/authenticated SELECT or INSERT privileges. RLS without client policies is intentional. A restricted runtime login and server-specific policies are still required before API integration; do not substitute the database owner or expose service-role keys.
Cloud runtime requires `DATABASE_URL` for the restricted role and `MARKBOT_DB_CA_PEM` containing the official Supabase root CA PEM. TLS verification remains enabled. Verify the Supabase project ref before provisioning credentials: on 2026-12-15, the installed Vercel Supabase resource pointed to a different project. Do not run migrations or application writes against that resource. The application now uses the directly configured PostgreSQL URL, not the automatic integration variables. Redis PING and cloud API health passed; the restricted runtime login is still a release gate. Bundle Elysia with Next.js so its router dependency is included in the deployed function.
The daemon is configured for one 1 GiB instance in gru1. Daemons are a Vercel beta
feature; check actual team quota and billing before treating the process as always-on.
Keep production/preview isolated when the persistent API is deployed.
