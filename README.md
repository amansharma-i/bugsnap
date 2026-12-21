# BugSnap

**Every bug has a story.**

A production-grade, privacy-first browser debugging and session replay SaaS platform featuring a Dark Neomorphic interface, consent-gated Recording SDK (`@bugsnap/sdk`), Manifest V3 Browser Extension, modular Fastify v5 ingestion API, durable bounded queue, sandboxed declarative replay engine, bug reporting, and multi-tenant RBAC.

**App Link: https://bugsnap.zeap.lol**

## Quick Start (Local Development)

```bash
# 1. Install workspace dependencies
npm install

# 2. Build shared types, SDK, API, and Web frontend
npm run build

# 3. Seed clearly labeled DEMO workspace
npm run db:seed

# 4. Run automated test suites
npm test

# 5. Start API server (port 4000) & Web frontend (port 3000)
npm run dev:api
npm run dev:web
```

### Demo Credentials (Clearly Labeled DEMO Data)
- **Email:** `demo@bugsnap.dev`
- **Password:** `BugSnapDemo123!`

## Production Infrastructure

Use `docker-compose.yml` to launch PostgreSQL 16 (initialized with `apps/api/src/db/schema.postgres.sql`), Redis 7, and MinIO (S3-compatible object storage):

```bash
docker compose up -d
```

See [DEVELOPMENT.md](./DEVELOPMENT.md) for ADRs & phase status, and [SECURITY.md](./SECURITY.md) for the OWASP Top 10 threat model and privacy guarantees.
