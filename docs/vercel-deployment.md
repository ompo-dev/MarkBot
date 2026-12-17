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

## Dashboard data flow

Reads: React components subscribe to Zustand's in-memory query store. Next.js
authenticates every eligible dashboard summary against PostgreSQL, then looks up
an encrypted, versioned Next Data Cache snapshot; on miss it consults Redis, and
on a second miss uses the existing authenticated daemon API and PostgreSQL.
The returned snapshot fills Redis, then Next, then Zustand. All browser responses
remain private/no-store; secrets and plaintext private snapshots are not cached
in the framework or Redis. Only the bounded admin/advertiser summaries qualify;
QR, connection status, user/owner permissions, details, media, arbitrary searches
and financial operations bypass the server snapshot cache.

Writes: components call the Zustand mutation action, Next routes the command
through encrypted Redis RPC, and the existing domain transaction commits in
PostgreSQL. Relevant committed mutations bump the shared cache generation,
including daemon workers and self-chat. Rollbacks and zero-row updates do not
invalidate. Zustand invalidates/refetches after commands and ignores responses
from old generations. Real and demo transports have separate stores; private
state is not persisted in browser storage and clears on session/account changes.

Redis uses at most 32 fixed snapshot slots (128 KiB each), with AES-GCM scope and
version binding and a hard 15-second expiry. The Next Data Cache key includes the
daemon instance, generation, scope and time bucket. Authentication is never
cached. The generation is deliberately global for cross-account marketplace
consistency. Direct SQL writes outside the daemon and failed invalidation are
covered by the hard TTL, not immediate invalidation. Live WhatsApp metadata
retains the connector's own refresh policy. No new services or environment
variables are required.

### WhatsApp connection status

The browser fetches an authoritative status snapshot when opening the workspace,
after a connection command, when returning to the tab or recovering network
connectivity. Only one status request runs at once; an action queues a trailing
refresh if needed. Stable, idle and paused sessions use a 60-second heartbeat,
reconnecting sessions use 5 seconds, and active pairing/consent uses 1.8 seconds.
Failures back off from 2 to 60 seconds. Hidden and offline tabs stop scheduling
requests. QR images are fetched only when the server's opaque QR revision changes
(older servers without a revision retain the safe existing download behavior).
This is adaptive polling, not a push transport: unexpected disconnects while
the tab remains open can take up to the heartbeat interval plus network latency
to appear. SSE/WebSocket push may be evaluated separately against function
duration, connection fanout and cost; neither is required for this optimization.

### Owner and public contact

MARKBOT_OWNER_PHONE is the server-side international number (digits only).
Owner authorization requires an authenticated ADMIN and a matching identity
from the connected WhatsApp socket or its previously verified encrypted
session. For Brazilian mobile numbers beginning with 8 or 9 before the
ninth-digit migration, the verified WhatsApp number can use its complete
pre-migration form. A requested pairing number is not proof. If unset, the legacy
MARKBOT_OWNER_ID allowlist remains available for local installations.
Mock mode never grants Owner permission; all real Owner routes enforce
the same capability independently of the UI.
Web group settings no longer expose minimum payout, exclusivity, extra
review or automatic approval. Saving through this endpoint writes neutral
values for these options and requires manual approval. Historical rule
versions and other enrollment workflows are preserved.
The public contact is +55 (51) 2185-0797, available without pairing on the
website. The operator must pair this official WhatsApp account in the
existing panel; only a verified connected socket for that exact number
accepts inbound public conversations. Personal accounts remain paired for
group administration and authorized delivery. No invocation or exit
keyword is required in the official direct chat.
The public assistant keeps encrypted, independent chat context in Redis
for up to 24 hours from the last turn, with per-peer and global rate limits.
It assists with questions, campaign drafts and illustrative previews.
An unlinked visitor can ask questions and draft examples only. Once a
customer pairs their own WhatsApp, the official socket resolves the inbound
sender against exactly one connected, verified customer identity and the
existing account consent. The existing campaign assistant executes creation,
payment simulation, group configuration and approvals under that customer's
actor and identity. The official socket sends replies, previews and approval
notifications; personal sockets keep group inventory and publication
authorization. Self-chat inbound commands are disabled in the cloud daemon.
Commercial scheduled delivery remains simulated; do not claim real group
publication until the separately authorized delivery path is validated.
No public sender inherits owner rights.
Set MARKBOT_OFFICIAL_CHAT_ENABLED=false to disable the public handler.
MARKBOT_CONTACT_PHONE can override the legal contact without changing
the verified official socket allowlist.
Pairing by phone uses Brazilian numbers (+55) validated at both boundaries.

Advertiser chart series aggregate campaign creation and first recorded
publication events by Sao Paulo date over the last 30 days. The reach
series sums members per published allocation, not distinct people. Real
views remain unmeasured; only mock data includes simulated views.
Keep production/preview isolated when the persistent API is deployed.
