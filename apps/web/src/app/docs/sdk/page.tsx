import React from 'react';
import { DocsShell, CodeBlock } from '@/components/DocsShell';

export const metadata = {
  title: 'Recording SDK reference',
  description: 'Full configuration, consent controls, masking rules, and reliability guarantees for @bugsnap/sdk.',
};

export default function SdkDocsPage() {
  return (
    <DocsShell
      title="Recording SDK (@bugsnap/sdk)"
      description="Explicit, consent-gated browser capture with source-level PII masking, idempotent batching, and offline retry queues."
    >
      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">Configuration options</h2>
        <div className="neo-surface overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
              <tr>
                <th className="py-3 px-4 font-medium">Option</th>
                <th className="py-3 px-4 font-medium">Default</th>
                <th className="py-3 px-4 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)]">
              {[
                ['endpoint', 'required', 'Base URL of your BugSnap API server'],
                ['apiKey', 'required', 'Scoped bsk_live_ or bsk_test_ ingestion key'],
                ['consentGranted', 'required', 'SDK refuses to capture or buffer until true'],
                ['samplingRate', '1.0', 'Fraction of sessions recorded (0.01 to 1.0)'],
                ['flushIntervalMs', '4000', 'Periodic batch upload interval'],
                ['maxBatchEvents', '50', 'Hard cap per batch (API enforces ≤ 250)'],
                ['maxSessionDurationMs', '1800000', 'Auto-stop and flush session after expiry'],
                ['maxRetries', '4', 'Exponential backoff + jitter retries on 429/5xx'],
              ].map(([opt, def, desc]) => (
                <tr key={opt}>
                  <td className="py-2.5 px-4 font-mono text-[var(--text-primary)]">{opt}</td>
                  <td className="py-2.5 px-4 font-mono">{def}</td>
                  <td className="py-2.5 px-4">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">Lifecycle &amp; masking controls</h2>
        <CodeBlock
          label="controls.ts"
          code={`// Explicit controls
recorder.start();
recorder.pause();
recorder.resume();
await recorder.stop({ flush: true });

// Instant GDPR revocation — clears memory & sessionStorage buffers
recorder.setConsent(false);

// Custom scrubbed telemetry events
recorder.captureCustomEvent('checkout_submitted', { plan: 'team' });

// HTML elements automatically masked inside SDK:
// <input type="password" />
// <input type="email" />
// <input type="tel" />
// <input autocomplete="cc-number" />
// <div data-bugsnap-mask="true">Private content</div>`}
        />
      </section>
    </DocsShell>
  );
}
