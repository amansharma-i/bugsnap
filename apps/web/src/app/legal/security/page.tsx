import React from 'react';
import Link from 'next/link';
import { BugsnapLogoMark } from '@/components/icons';

export const metadata = {
  title: 'Security Policy',
  description: 'BugSnap OWASP defenses, cryptography, multi-tenant isolation, and responsible disclosure.',
};

export default function SecurityPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-subtle)] px-6 h-16 flex items-center justify-between max-w-4xl mx-auto">
        <Link href="/" className="flex items-center gap-2.5">
          <BugsnapLogoMark size={26} />
          <span className="font-semibold text-sm">BugSnap</span>
        </Link>
        <Link href="/" className="text-xs text-[var(--accent-primary)] hover:underline">Back home</Link>
      </header>
      <main className="max-w-4xl mx-auto px-6 py-12 space-y-6">
        <h1 className="text-3xl font-semibold tracking-tight">Security &amp; Responsible Disclosure</h1>
        {[
          ['Authentication & Cryptography', 'Passwords use memory-hard scrypt hashing. Access tokens are short-lived JWTs paired with rotating refresh tokens with family reuse detection. Optional TOTP MFA secrets are encrypted at rest with AES-256-GCM.'],
          ['Multi-Tenant Isolation', 'Every protected route enforces server-side RBAC and explicit organization_id predicates. API keys are SHA-256 hashed at rest and shown only once at issuance.'],
          ['Reporting Vulnerabilities', 'If you discover a security issue, please email security@bugsnap.dev with reproduction steps and avoid accessing other organizations’ data.'],
        ].map(([title, body]) => (
          <section key={title} className="neo-surface p-6 space-y-2">
            <h2 className="text-base font-medium">{title}</h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{body}</p>
          </section>
        ))}
      </main>
    </div>
  );
}
