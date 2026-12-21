import React from 'react';
import Link from 'next/link';
import { DocsShell } from '@/components/DocsShell';

export const metadata = {
  title: 'Browser extension (Manifest V3)',
  description: 'Install the minimal-permission BugSnap Chrome, Edge, and Brave extension.',
};

export default function ExtensionDocsPage() {
  const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/+$/, '');
  return (
    <DocsShell
      title="Browser extension (MV3)"
      description="Capture authorized staging or production sessions directly from Chrome, Edge, or Brave without adding code."
    >
      <div className="neo-surface p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[15px] font-medium">bugsnap-extension-mv3-v1.0.0.zip</div>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            Permissions requested: <code className="font-mono">activeTab</code>, <code className="font-mono">storage</code>, <code className="font-mono">scripting</code> (no stealth <code className="font-mono">&lt;all_urls&gt;</code> access).
          </p>
        </div>
        <a href={`${apiBase}/api/v1/downloads/extension-zip`} className="btn-ember h-10 px-4 text-[13px]">
          Download extension zip
        </a>
      </div>

      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">Install steps</h2>
        <ol className="space-y-2.5 text-[14px] text-[var(--text-secondary)] list-decimal list-inside">
          <li>Download and unzip <code className="font-mono">bugsnap-extension-mv3-v1.0.0.zip</code> into a folder.</li>
          <li>Open <code className="font-mono">chrome://extensions</code> and enable <strong>Developer mode</strong>.</li>
          <li>Click <strong>Load unpacked</strong> and select the extracted folder.</li>
          <li>Pin <strong>BugSnap Authorized Recorder</strong>, paste your API endpoint and project key from <Link href="/projects" className="text-[var(--accent-primary)] hover:underline">Projects</Link>, list your authorized origins, check explicit consent, and click <strong>Start Recording</strong>.</li>
        </ol>
      </section>
    </DocsShell>
  );
}
