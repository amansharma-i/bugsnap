# BUGSNAP — Engineering & Development Log

## Architecture Overview

BUGSNAP is built as a modular TypeScript monorepo (`npm workspaces`):

```
BugSnap/
├── packages/
│   ├── shared/     # Zod schemas, RBAC permission matrix, typed error codes, constants, redaction utilities
│   └── sdk/        # @bugsnap/sdk — consent-aware browser recording SDK (rrweb-compatible event capture, masking, batching, retries, offline buffer)
├── apps/
│   ├── api/        # Fastify v5 API gateway, auth, ingestion pipeline, bounded queue + worker, replay service, WebSocket live updates, object store
│   ├── web/        # Next.js 15 App Router frontend (Dark Neomorphic design system, custom SVG icons, AI-assisted empty-state illustrations)
│   └── extension/  # Manifest V3 browser extension for explicit, authorized-origin debugging sessions
├── docker-compose.yml
├── SECURITY.md
└── DEVELOPMENT.md
```

## Key Architectural Decisions (ADRs)

### ADR-001: Dual-Engine Persistence (PostgreSQL schema + embedded `node:sqlite` for zero-dependency local dev)
- Production targets PostgreSQL 16 (`apps/api/src/db/schema.postgres.sql`) with connection pooling, strict foreign keys, composite tenant-scoped indexes, and retention cleanup jobs.
- Local development uses Node 24's built-in `node:sqlite` (`DatabaseSync`) with `PRAGMA foreign_keys = ON`, `WAL` journal mode, parameterized prepared statements, and explicit transactions — zero native compilation required on Windows, and 100% real relational persistence.

### ADR-002: Bounded Asynchronous Ingestion Pipeline
`Browser SDK -> Fastify API Gateway -> API Key / Origin Auth -> Zod Validation -> Rate Limit -> Idempotent Batch Receipt -> Bounded Queue -> Background Worker -> Object Store + Indexed Metadata -> Replay Service`
- Duplicate uploads are safely deduplicated via unique constraint `(recording_id, idempotency_key)` and `(recording_id, sequence_number)`.
- Payloads are capped at `1 MiB` compressed/JSON per batch and `250` events per batch.
- Queue depth is explicitly bounded (`INGEST_QUEUE_MAX_DEPTH=5000`); when full, the API returns HTTP `429`/`503` with `Retry-After` (backpressure).
- Redis + BullMQ configuration is documented and supported via `docker-compose.yml`; local mode uses a durable DB-backed `ingestion_jobs` queue with lease locking, exponential backoff + jitter, and dead-letter state (`dead`).

### ADR-003: Object Storage for Recording Payloads & Attachments
- Large rrweb/DOM event batches and bug report attachments are never crammed into oversized relational rows.
- Storage uses SHA-256 content-addressed keys under a pluggable `ObjectStorage` interface (local path-traversal-safe store in dev, S3/MinIO-compatible configuration in production).
- Attachment downloads require short-lived HMAC-signed URLs verified server-side.

### ADR-004: Defense-in-Depth Auth & Multi-Tenancy
- Passwords hashed with **Argon2id** (`@node-rs/argon2`) or `crypto.scrypt` fallback if binary unavailable; never plaintext.
- Short-lived JWT access tokens (`15m`) + rotating opaque refresh tokens stored as SHA-256 digests in the database (`sessions` table) with reuse detection and revocation.
- Optional RFC 6238 **TOTP MFA** with AES-256-GCM encrypted secrets at rest.
- Strict server-side **RBAC** (`owner`, `admin`, `developer`, `viewer`) + organization scoping on every single query to prevent IDOR and cross-tenant data leakage.
- CSRF protection via `SameSite=Lax` cookies + strict Origin validation on state-changing requests.

### ADR-005: Privacy-First Recording & Safe Replay
- Masking executes **inside the SDK** before batching: password fields, credit card patterns, bearer tokens, JWTs, API keys, `input[type=email|password|tel]`, and `[data-bugsnap-mask]` elements are stripped/masked at source.
- The replay engine validates every event via Zod and renders DOM snapshots inside a sandboxed `<iframe>` (`sandbox=""` / strict CSP with zero script execution). No `eval`, no `dangerouslySetInnerHTML` on untrusted payloads.

### ADR-006: Dark Neomorphism Design Language
- Palette: `#15151B` bg, `#1D1D26` primary surface, `#242430` secondary, `#292936` elevated, `#A78BFA` / `#8B5CF6` lavender accents, `#F5F3FA` / `#A09DAC` text.
- Soft paired light/dark ambient shadows on raised surfaces, subtle inset shadows on inputs/recessed panels, restrained lavender strictly for active/primary actions.
- Original geometric SVG icon system + custom AI-assisted illustrations for empty states and showcases (no emoji icons, no Spatial UI glass bloat).

## Phase Status

- [x] Phase 1: Architecture, Dark Neomorphic Design System, Auth (scrypt + rotating refresh + TOTP MFA), DB Schema (PostgreSQL 16 + embedded SQLite WAL), Landing Page, Dashboard
- [x] Phase 2: Recording SDK (`@bugsnap/sdk`), Consent & Privacy Controls (at-source masking/redaction), Event Ingestion Pipeline, Bounded Durable Queue, Content-Addressed Persistence
- [x] Phase 3: Session Explorer, Sandboxed Declarative Replay Engine, Timeline with Error Markers, Console/Navigation/JSON Inspection
- [x] Phase 4: Bug Reports, Projects, Authorized Origins, One-Time API Keys, Teams, Invitations, RBAC, Audit Logs, Signed Attachment URLs
- [x] Phase 5: Manifest V3 Browser Extension (`apps/extension`), Security Hardening, Automated Test Suites, Live Smoke Test & Documentation

## Verified Checks (Actual Results)

- `@bugsnap/shared` unit tests: **7 / 7 passed**
- `@bugsnap/sdk` unit tests: **4 / 4 passed**
- `@bugsnap/api` integration & security tests: **4 / 4 passed** (Auth/MFA/refresh-reuse detection, multi-tenant isolation & IDOR, consent/origin/idempotency/redaction ingestion pipeline, HMAC-signed attachment downloads)
- Full monorepo TypeScript `typecheck`: **0 errors** across `shared`, `sdk`, `api`, `web`
- Next.js 15 production build (`@bugsnap/web`): **14/14 routes compiled cleanly**
- Live API smoke test against seeded database: `/health`, `/api/v1/system/status`, demo login, dashboard stats, recordings list, replay events, and bug reports all verified (`200 OK`)

## Known Limitations
- Local default environment runs with embedded `node:sqlite` (WAL + foreign keys), a durable DB-backed bounded job queue, and local content-addressed object storage because Docker/PostgreSQL/Redis are not pre-installed in this host environment.
- Production deployment specs (`docker-compose.yml` + `apps/api/src/db/schema.postgres.sql`) are included for PostgreSQL 16, Redis 7, and MinIO/S3.
- Live email delivery for invitations/password resets is represented by verifiable tokens returned only in explicit dev mode (never exposed in production).
- Playwright browser E2E suite is not yet installed/executed because this host environment did not include Playwright binaries; `apps/web` production build and live API smoke tests were run instead.
- `npm install` reported 3 transitive advisories (1 moderate, 2 high) — review with `npm audit` prior to production release.
