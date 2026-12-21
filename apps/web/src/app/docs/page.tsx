'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { DocsShell, CodeBlock } from '@/components/DocsShell';
import { SpatialSpotlightCard } from '@/components/SpatialMotion';
import { API_BASE } from '@/lib/api';

interface Artifact {
  id: string;
  filename: string;
  title: string;
  version: string;
  category: string;
  description: string;
  available: boolean;
  byteSize: number;
  sha256: string | null;
  downloadUrl: string;
}

export default function DocsHomePage() {
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [loadErr, setLoadErr] = useState(false);

  useEffect(() => {
    fetch(`${API_BASE}/api/v1/downloads/info`)
      .then((r) => r.json())
      .then((json: { ok?: boolean; data?: { artifacts: Artifact[] } }) => {
        if (json.ok && json.data?.artifacts) setArtifacts(json.data.artifacts);
        else setLoadErr(true);
      })
      .catch(() => setLoadErr(true));
  }, []);

  return (
    <DocsShell
      title="Downloads & documentation"
      description="Download the recording SDK, shared schemas, Manifest V3 Chrome extension, and self-hosting assets directly — or follow every guide from first capture to production mastery."
    >
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[20px] font-medium">Official downloads</h2>
          <span className="font-mono text-[12px] text-[var(--text-muted)]">v1.0.0 · SHA-256 verified</span>
        </div>

        {loadErr && (
          <div className="neo-surface p-4 text-[13px] text-[var(--status-warning)]">
            Start the API server (`npm run dev:api`) to fetch live checksums and direct bundle downloads.
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          {artifacts.map((art) => (
            <SpatialSpotlightCard key={art.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-[var(--accent-primary)] capitalize">{art.category}</span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {art.available ? `${(art.byteSize / 1024).toFixed(1)} KB` : 'Unavailable'}
                  </span>
                </div>
                <h3 className="text-[15px] font-medium">{art.title}</h3>
                <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">{art.description}</p>
                {art.sha256 && (
                  <p className="font-mono text-[10px] text-[var(--text-muted)] truncate" title={art.sha256}>
                    sha256: {art.sha256.slice(0, 24)}…
                  </p>
                )}
              </div>
              <a
                href={`${API_BASE}${art.downloadUrl}`}
                className={art.category === 'sdk' ? 'btn-ember w-full h-9 text-[13px]' : 'neo-btn-secondary w-full h-9 text-[13px]'}
              >
                Download {art.filename}
              </a>
            </SpatialSpotlightCard>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">Install from source or workspace</h2>
        <CodeBlock
          label="shell"
          code={`# Install BugSnap monorepo dependencies
npm install

# Build @bugsnap/shared and @bugsnap/sdk
npm run build:shared && npm run build:sdk

# Or unpack bugsnap-sdk-v1.0.0.zip into your project and import:
import { BugsnapRecorder } from './bugsnap-sdk/index.js';`}
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-[20px] font-medium">Guides: getting started to mastering</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            ['/docs/getting-started', 'Getting started', 'Create a project, register an origin, get an API key, and capture your first replay in 5 minutes.'],
            ['/docs/sdk', 'Recording SDK', 'Full configuration, consent controls, sampling, offline retry queue, and source masking rules.'],
            ['/docs/extension', 'Browser extension (MV3)', 'Install the unpacked Chrome/Edge extension and debug authorized origins without editing code.'],
            ['/docs/api-keys', 'API keys & scopes', 'Release, rotate, scope, and revoke BugSnap ingestion keys securely.'],
            ['/docs/api-reference', 'REST & WebSocket API', 'Endpoints for auth, ingestion, recordings, bug reports, signed attachments, and live WS feeds.'],
            ['/docs/privacy-security', 'Privacy & security', 'PII redaction regexes, OWASP controls, scrypt, rotating refresh tokens, and TOTP MFA.'],
            ['/docs/self-hosting', 'Self-hosting & Docker', 'Deploy PostgreSQL 16, Redis 7, MinIO/S3, and TLS behind a reverse proxy.'],
            ['/docs/mastering', 'Mastering BugSnap', 'Backpressure tuning, sampling strategies, CI workflows, keyboard shortcuts, and replay debugging.'],
          ].map(([href, title, desc]) => (
            <Link key={href} href={href!} className="neo-surface spatial-spotlight p-5 space-y-1.5 hover:-translate-y-0.5 block">
              <div className="text-[15px] font-medium text-[var(--text-primary)]">{title}</div>
              <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">{desc}</p>
            </Link>
          ))}
        </div>
      </section>
    </DocsShell>
  );
}
