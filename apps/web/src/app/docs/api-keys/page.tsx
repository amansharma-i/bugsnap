'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { DocsShell, CodeBlock } from '@/components/DocsShell';
import { useAuth } from '@/components/AuthProvider';
import { apiRequest } from '@/lib/api';

interface ProjectSummary {
  id: string;
  name: string;
}

export default function ApiKeysDocsPage() {
  const { user, activeOrg, loading } = useAuth();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProject, setSelectedProject] = useState('');
  const [keyName, setKeyName] = useState('Production Web Key');
  const [issuedKey, setIssuedKey] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (loading || !user || !activeOrg) {
      setProjects([]);
      return;
    }
    apiRequest<ProjectSummary[]>('/api/v1/projects')
      .then((list) => {
        setProjects(list);
        if (list[0]) setSelectedProject(list[0].id);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load projects');
      });
  }, [loading, user, activeOrg]);

  async function issueKey(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setIssuedKey('');
    try {
      const res = await apiRequest<{ secretKey: string }>(`/api/v1/projects/${selectedProject}/api-keys`, {
        method: 'POST',
        body: JSON.stringify({ name: keyName.trim(), scopes: ['ingest'] }),
      });
      setIssuedKey(res.secretKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue key');
    }
  }

  return (
    <DocsShell
      title="API keys & scopes"
      description="BugSnap releases project-scoped ingestion keys hashed with SHA-256 at rest and shown exactly once at creation."
    >
      {/* Live quick-issue card when signed in */}
      <section className="neo-surface p-6 space-y-4">
        <h2 className="text-[18px] font-medium">Release a new ingestion key</h2>
        {projects.length === 0 ? (
          <p className="text-[14px] text-[var(--text-secondary)]">
            <Link href="/login?next=/docs/api-keys" className="text-[var(--accent-primary)] hover:underline">Sign in</Link> or open <Link href="/projects" className="text-[var(--accent-primary)] hover:underline">Projects</Link> to generate a <code className="font-mono">bsk_live_…</code> API key for your organization.
          </p>
        ) : (
          <form onSubmit={issueKey} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <select value={selectedProject} onChange={(e) => setSelectedProject(e.target.value)} className="neo-input">
                {projects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[var(--surface-solid)]">{p.name}</option>
                ))}
              </select>
              <input required value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Key label" className="neo-input" />
            </div>
            <button type="submit" className="btn-ember h-9 px-4 text-[13px]">Issue API key</button>
            {error && <p className="text-[13px] text-[var(--status-error)]">{error}</p>}
            {issuedKey && (
              <div className="neo-inset p-4 space-y-1">
                <div className="text-[12px] text-[var(--status-success)]">Copy now — shown once only</div>
                <div className="font-mono text-[12px] break-all select-all">{issuedKey}</div>
              </div>
            )}
          </form>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-[20px] font-medium">Using your key with the ingestion API</h2>
        <CodeBlock
          label="curl"
          code={`curl -X POST http://127.0.0.1:4000/api/v1/ingest/batches \\
  -H "Content-Type: application/json" \\
  -H "X-Bugsnap-Key: bsk_live_YOUR_KEY" \\
  -H "Origin: https://app.example.com" \\
  -d '{"sessionId":"sess_abc12345","idempotencyKey":"sess_abc12345:0:1","sequenceNumber":0,"consentGranted":true,"pageUrl":"https://app.example.com/","startedAt":1700000000000,"events":[{"eventId":"evt_001","type":"meta","timestamp":1700000000000}]}'`}
        />
      </section>

      <section className="space-y-2 text-[14px] text-[var(--text-secondary)]">
        <h2 className="text-[20px] font-medium text-[var(--text-primary)]">Key lifecycle &amp; hygiene</h2>
        <p>Only users with <code className="font-mono">owner</code> or <code className="font-mono">admin</code> roles may issue or revoke keys. Revoked keys stop accepting batches immediately across all endpoints.</p>
      </section>
    </DocsShell>
  );
}
