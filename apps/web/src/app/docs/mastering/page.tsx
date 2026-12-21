import React from 'react';
import { DocsShell, CodeBlock } from '@/components/DocsShell';

export const metadata = {
  title: 'Mastering BugSnap',
  description: 'High-volume ingestion tuning, sampling strategies, race-condition debugging, and keyboard mastery.',
};

export default function MasteringDocsPage() {
  return (
    <DocsShell
      title="Mastering BugSnap"
      description="Practical patterns for high-traffic production apps, faster root-cause analysis, and keyboard-first debugging."
    >
      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">Adaptive sampling &amp; backpressure</h2>
        <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
          For high-traffic sites, set <code className="font-mono">samplingRate: 0.1</code> (10%) on normal traffic and keep explicit SDK capture active on critical checkout/onboarding flows. The ingestion API enforces <code className="font-mono">INGEST_QUEUE_MAX_DEPTH</code> and returns HTTP <code className="font-mono">503</code> with <code className="font-mono">Retry-After</code> so clients back off cleanly with jitter.
        </p>
        <CodeBlock
          label="production-sampling.ts"
          code={`const recorder = new BugsnapRecorder({
  endpoint: process.env.NEXT_PUBLIC_API_URL!,
  apiKey: process.env.NEXT_PUBLIC_BUGSNAP_INGEST_KEY!,
  consentGranted: hasAnalyticsConsent(),
  samplingRate: location.pathname.startsWith('/checkout') ? 1.0 : 0.15,
  maxBatchEvents: 40,
  flushIntervalMs: 5000,
  onUploadAck: ({ batchId, acceptedEvents }) => {
    console.debug('[bugsnap] uploaded', batchId, acceptedEvents);
  },
});`}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">Keyboard mastery</h2>
        <div className="grid sm:grid-cols-2 gap-3 text-[13px]">
          {[
            ['⌘K / Ctrl+K', 'Open command palette anywhere'],
            ['?', 'Display full shortcut cheat-sheet'],
            ['G then D', 'Jump to Overview dashboard'],
            ['G then R', 'Jump to Recordings explorer'],
            ['G then B', 'Jump to Bug reports'],
            ['G then P', 'Jump to Projects & API keys'],
          ].map(([k, v]) => (
            <div key={k} className="neo-inset px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">{v}</span>
              <span className="keycap">{k}</span>
            </div>
          ))}
        </div>
      </section>
    </DocsShell>
  );
}
