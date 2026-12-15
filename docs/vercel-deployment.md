# MarkBot — GitHub / Vercel

Vercel project `markbot`, linked to `ompo-dev/MarkBot`, production branch `main`.
Native Git integration deploys pushes; GitHub Actions validates types, tests, secret policy,
dependency audit, static output and container scans. Vercel repeats type checking and tests
before building the web bundle. No Vercel personal token is needed in GitHub Actions.

This is the protected web deployment, not a serverless replacement for the existing
Bun/Elysia API, BullMQ workers, persistent WhatsApp connector or media scanner.
Until a secure backend is configured, remote private API operations are unavailable.
Do not bypass authentication or treat the deployed static frontend as commercial readiness.
Redis integration must supply `REDIS_URL` to server-side execution; never bundle it in JS.
Supabase project `MarkBot` (São Paulo, ref `eziepnxodzirzomzpjit`) has all 14 schema migrations applied in dependency order, including the late transition triggers. The cloud hardening SQL in `infra/supabase/private-schema.sql` was applied in the same migration. Verification: 44 tables, all 44 RLS-enabled, no anon/authenticated SELECT or INSERT privileges. RLS without client policies is intentional. A restricted runtime login and server-specific policies are still required before API integration; do not substitute the database owner or expose service-role keys.
Keep production/preview isolated when the persistent API is deployed.
