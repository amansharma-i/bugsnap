import React from 'react';
import { DocsShell } from '@/components/DocsShell';

export const metadata = {
  title: 'Privacy & security',
  description: 'Defense-in-depth architecture, PII masking, multi-tenant isolation, and OWASP controls.',
};

export default function PrivacySecurityDocsPage() {
  return (
    <DocsShell
      title="Privacy & security"
      description="Privacy and tenant isolation are enforced inside the SDK, API middleware, database queries, object store, and replay renderer."
    >
      <div className="grid sm:grid-cols-2 gap-4">
        {[
          ['SDK-level masking', 'Passwords, emails, telephone inputs, credit-card Luhn matches, JWTs, bearer tokens, SSNs, API keys, and [data-bugsnap-mask] nodes are scrubbed prior to serialization.'],
          ['Authentication', 'scrypt password hashing, 15-min JWT access tokens, rotating opaque refresh tokens with family reuse revocation, Google OAuth CSRF state check, and optional AES-256-GCM TOTP MFA.'],
          ['Multi-tenant isolation', 'Every protected route checks organization membership and RBAC role server-side and filters SQL queries by organization_id. Cross-org IDs return 404/403.'],
          ['Replay safety', 'Replay uses declarative React rendering over validated JSON nodes — zero eval, zero dangerouslySetInnerHTML, zero script execution.'],
        ].map(([title, body]) => (
          <div key={title} className="neo-surface p-6 space-y-2">
            <h2 className="text-[16px] font-medium">{title}</h2>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">{body}</p>
          </div>
        ))}
      </div>
    </DocsShell>
  );
}
