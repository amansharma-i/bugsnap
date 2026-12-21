import React from 'react';
import Link from 'next/link';
import { BugsnapLogoMark } from '@/components/icons';

export const metadata = {
  title: 'Terms of Service',
  description: 'Authorized debugging rules, acceptable use, and service terms for BugSnap.',
};

export default function TermsPage() {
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
          <h1 className="text-3xl font-semibold tracking-tight">Terms of Service</h1>
          <p className="text-xs text-[var(--text-secondary)]">Last updated: December 21, 2026</p>
        </div>
        {[
          ['1. Authorized Websites Only', 'You may only deploy the BugSnap SDK or Manifest V3 extension on websites and applications that you own or have explicit written authorization to debug.'],
          ['2. Prohibited Use', 'Stealth surveillance, credential theft, bypassing browser sandboxes, scraping unauthorized domains, and attempting to circumvent rate limits or multi-tenant isolation are strictly prohibited.'],
          ['3. Account Security', 'You are responsible for protecting your credentials and API keys. Revoke compromised ingestion keys immediately inside Project Settings.'],
          ['4. Service Availability', 'We provide BugSnap with bounded queues, idempotent retries, and reasonable uptime targets, while advising customers to maintain independent backups of critical bug artifacts.'],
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
