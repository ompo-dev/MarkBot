# MarkBot — GitHub / Vercel

Vercel project `markbot`, linked to `ompo-dev/MarkBot`, production branch `main`.
Native Git integration deploys pushes; GitHub Actions validates types, tests, secret policy,
dependency audit, static output and container scans. Vercel repeats type checking and tests
before building the web bundle. No Vercel personal token is needed in GitHub Actions.

The same Next.js App Router deployment serves the existing compiled React UI at /,
and mounts the Elysia API at /v1/[...path] and /health. Local Bun/Docker execution remains
supported. The cloud adapter refuses an embedded database, requires managed schema
and Redis, and uses an explicit cloud-sandbox mode. No local onboarding, real payment
webhooks, persistent connector writes or filesystem media upload in a function.
BullMQ workers, WhatsApp sockets and media screening still need persistent execution
or a separately validated platform-native implementation. Do not bypass authentication
or treat a successful Next.js build as commercial readiness.
Redis integration must supply `REDIS_URL` to server-side execution; never bundle it in JS.
Supabase project `MarkBot` (São Paulo, ref `eziepnxodzirzomzpjit`) has all 14 schema migrations applied in dependency order, including the late transition triggers. The cloud hardening SQL in `infra/supabase/private-schema.sql` was applied in the same migration. Verification: 44 tables, all 44 RLS-enabled, no anon/authenticated SELECT or INSERT privileges. RLS without client policies is intentional. A restricted runtime login and server-specific policies are still required before API integration; do not substitute the database owner or expose service-role keys.
Cloud runtime requires `DATABASE_URL` for the restricted role and `MARKBOT_DB_CA_PEM` containing the official Supabase root CA PEM. TLS verification remains enabled. Verify the Supabase project ref before provisioning credentials: on 2026-12-15, the installed Vercel Supabase resource pointed to a different project. Do not run migrations or application writes against that resource. Redis PING passed; the restricted MarkBot database login and correct project integration remain to be configured. Bundle Elysia with Next.js so its router dependency is included in the deployed function.
Keep production/preview isolated when the persistent API is deployed.
