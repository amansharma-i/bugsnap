import React from 'react';
import Link from 'next/link';
import { BugsnapLogoMark } from '@/components/icons';

export const metadata = {
  title: 'Privacy Policy',
  description: 'How BugSnap protects user privacy, enforces SDK-level masking, and handles session telemetry.',
};

export default function PrivacyPolicyPage() {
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
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">Privacy Policy</h1>
          <p className="text-xs text-[var(--text-secondary)]">Last updated: December 21, 2026</p>
        </div>
        {[
          ['1. Consent-First Architecture', 'BugSnap recording SDKs and the Manifest V3 browser extension strictly require explicit consent and authorized origin configuration prior to collecting any interaction event.'],
          ['2. Data We Never Collect', 'We never collect passwords, payment card numbers, CVVs, authentication tokens, JWTs, cookies, SSNs, or fields marked with data-bugsnap-mask. Masking executes inside the browser before network upload and is verified server-side.'],
          ['3. Account & Personalization Data', 'When you register via email or Google OAuth, we store your email, display name, optional bio, avatar image, theme, sound, and notification preferences strictly to deliver your workspace.'],
          ['4. Retention & Deletion', 'Projects enforce configurable retention windows (1–365 days). Organization owners and admins can delete recordings, attachments, or entire projects at any time.'],
          ['5. Contact & Data Rights', 'To request GDPR/CCPA data export or deletion, delete your workspace in settings or contact privacy@bugsnap.dev.'],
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
