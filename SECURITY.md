# BUGSNAP Security Architecture & Threat Model

BUGSNAP handles sensitive browser debugging telemetry. Security and user privacy are enforced as hard invariants across the SDK, API, database, storage, replay engine, and browser extension.

## OWASP Top 10 Mitigations

| Risk | Mitigation |
| --- | --- |
| **A01 Broken Access Control** | Every protected API route requires verified auth + server-side organization membership + RBAC role check + project scoping. All queries include `organization_id` predicates. Cross-org lookups return `404` / `403` without leaking resource existence. |
| **A02 Cryptographic Failures** | Passwords hashed with Argon2id (or scrypt if native module unavailable). Refresh tokens and API keys stored as SHA-256 hashes only (API keys shown once at creation). MFA secrets encrypted with AES-256-GCM. HMAC-SHA256 signed download URLs. |
| **A03 Injection** | 100% parameterized SQL statements across repositories. Zod schema validation rejects unexpected keys (`strict()` / explicit picks) to prevent mass assignment. Safe DOM rendering in replay sandbox (`sandbox=""` iframe, no script tags). |
| **A04 Insecure Design** | Consent-gated SDK recording, authorized-origin allowlist verification on ingestion, explicit user-initiated Manifest V3 extension recording, bounded queues with backpressure, idempotent ingestion keys. |
| **A05 Security Misconfiguration** | Strict security headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`). Explicit CORS origin allowlist (no wildcard with credentials). |
| **A06 Vulnerable Components** | Minimal, actively maintained dependencies. `npm audit` run during Phase 5 verification. |
| **A07 Identification & Auth Failures** | Short-lived JWT access tokens (`15m`), rotating opaque refresh tokens with reuse detection, rate-limited auth endpoints, optional TOTP MFA, explicit session revocation, audit-logged auth events. |
| **A08 Software & Data Integrity** | SHA-256 integrity digests on stored recording batches and attachments. Idempotency keys prevent replay/duplication corruption. Strict attachment MIME & size allowlists. |
| **A09 Logging & Monitoring Failures** | Structured JSON logs with request IDs (`x-request-id`). Passwords, cookies, bearer tokens, API keys, and card numbers are redacted from logs. Security-relevant actions recorded in `audit_logs`. |
| **A10 SSRF** | Server never fetches arbitrary user-supplied URLs. Website origin checks parse via `new URL()` and strictly compare normalized `protocol + host + port`. |

## Strict Prohibitions

BUGSNAP explicitly refuses to implement:
- Stealth or hidden recording without consent
- Credential, password, cookie, or payment-card capture
- Arbitrary website recording outside registered, authorized origins
- Arbitrary JavaScript execution from replay payloads
- Unbounded uploads or unbounded background queues
- Stack traces or internal SQL errors returned to clients

## Reporting & Key Rotation

1. Set cryptographically random secrets in `.env` (`JWT_ACCESS_SECRET`, `JWT_REFRESH_PEPPER`, `SIGNED_URL_SECRET`, `ENCRYPTION_KEY`) before any production deployment.
2. Rotate project ingestion API keys from Project Settings; revoked keys stop ingesting immediately.
3. Configure retention windows per project; expired recordings and object blobs are purged transactionally by the retention job.
