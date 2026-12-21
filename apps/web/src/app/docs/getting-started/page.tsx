import React from 'react';
import Link from 'next/link';
import { DocsShell, CodeBlock } from '@/components/DocsShell';

export const metadata = {
  title: 'Getting started',
  description: 'Go from zero to your first consent-aware BugSnap session replay in five minutes.',
};

export default function GettingStartedPage() {
  return (
    <DocsShell
      title="Getting started"
      description="Capture your first consent-aware browser session replay and inspect runtime errors in five minutes."
    >
      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">1. Create a project and authorize your origin</h2>
        <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
          Open <Link href="/projects" className="text-[var(--accent-primary)] hover:underline">Projects</Link>, create a workspace project, and add the exact origin you own (for example <code className="font-mono text-[13px]">http://localhost:3000</code> or <code className="font-mono text-[13px]">https://app.example.com</code>). BugSnap refuses ingestion from unlisted origins.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">2. Copy your one-time ingestion API key</h2>
        <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
          When you create a project, BugSnap generates a scoped <code className="font-mono text-[13px]">bsk_live_…</code> key and stores only its SHA-256 hash. Copy it immediately or rotate a new key anytime from Project Settings.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">3. Download &amp; initialize the SDK</h2>
        <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
          Download <Link href="/docs" className="text-[var(--accent-primary)] hover:underline">bugsnap-sdk-v1.0.0.zip</Link> (or import <code className="font-mono text-[13px]">@bugsnap/sdk</code> inside the monorepo) and start recording only after explicit user consent.
        </p>
        <CodeBlock
          label="init-bugsnap.ts"
          code={`import { BugsnapRecorder } from '@bugsnap/sdk';

const recorder = new BugsnapRecorder({
  endpoint: 'http://127.0.0.1:4000',
  apiKey: process.env.NEXT_PUBLIC_BUGSNAP_INGEST_KEY!,
  consentGranted: true, // Refuse to record when false
  samplingRate: 1.0,
  flushIntervalMs: 4000,
});

recorder.start();`}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">4. Verify inside the replay inspector</h2>
        <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
          Or test instantly with zero setup in the <Link href="/sdk-lab" className="text-[var(--accent-primary)] hover:underline">SDK lab</Link>. Every captured session appears under <Link href="/recordings" className="text-[var(--accent-primary)] hover:underline">Recordings</Link> with declarative DOM replay, console logs, and ember error markers.
        </p>
      </section>
    </DocsShell>
  );
}
