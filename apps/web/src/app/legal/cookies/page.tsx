'use client';

import React from 'react';
import Link from 'next/link';
import { BugsnapLogoMark } from '@/components/icons';

export default function CookiesPage() {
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
          <h1 className="text-3xl font-semibold tracking-tight">Cookie Policy</h1>
          <p className="text-xs text-[var(--text-secondary)]">Transparent cookie &amp; storage usage on BugSnap</p>
        </div>

        <section className="neo-surface p-6 space-y-3 text-sm text-[var(--text-secondary)]">
          <div className="neo-inset p-4">
            <div className="font-medium text-[var(--text-primary)]">Essential Cookies (Always Active)</div>
            <p className="text-xs mt-1">
              `bugsnap_at`, `bugsnap_rt`, `bugsnap_oauth_state`, `bugsnap_oauth_next` — HttpOnly, SameSite=Lax cookies required for secure authentication, refresh rotation, and OAuth CSRF protection.
            </p>
          </div>
          <div className="neo-inset p-4">
            <div className="font-medium text-[var(--text-primary)]">Preferences Storage (Optional)</div>
            <p className="text-xs mt-1">
              Remembers your theme (`system`, `dark-neo`, `light-neo`, `midnight`), gesture sound effects, and keyboard shortcut settings.
            </p>
          </div>
          <div className="neo-inset p-4">
            <div className="font-medium text-[var(--text-primary)]">Analytics (Opt-in Only)</div>
            <p className="text-xs mt-1">
              BugSnap does not run third-party ad trackers. Optional aggregate analytics remain disabled unless you explicitly opt in.
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('bugsnap:open-cookie-prefs'))}
              className="neo-btn-primary text-xs"
            >
              Manage Cookie Preferences
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
