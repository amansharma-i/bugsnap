'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { IconCopy, IconGlobe, IconKey, IconPlus, IconTrash } from '@/components/icons';
import { apiRequest } from '@/lib/api';

interface ProjectSummary {
  id: string;
  name: string;
  slug: string;
  description: string;
  retentionDays: number;
  samplingRate: number;
  status: string;
  isDemo: boolean;
  recordingCount: number;
  errorCount: number;
  websiteCount: number;
}

interface ProjectDetail extends ProjectSummary {
  websites: Array<{ id: string; name: string; origin: string; environment: string }>;
  apiKeys: Array<{ id: string; name: string; keyPrefix: string; revokedAt: string | null; lastUsedAt: string | null }>;
}

export default function ProjectsPage() {
  const { activeOrg } = useAuth();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selected, setSelected] = useState<ProjectDetail | null>(null);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newOrigin, setNewOrigin] = useState('http://localhost:3000');
  const [siteOrigin, setSiteOrigin] = useState('');
  const [error, setError] = useState('');

  const loadProjects = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const list = await apiRequest<ProjectSummary[]>('/api/v1/projects');
      setProjects(list);
      if (list[0]) {
        const detail = await apiRequest<ProjectDetail>(`/api/v1/projects/${list[0].id}`);
        setSelected(detail);
      } else {
        setSelected(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load projects');
    }
  }, [activeOrg]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  async function selectProject(id: string) {
    setRevealedKey(null);
    setError('');
    try {
      const detail = await apiRequest<ProjectDetail>(`/api/v1/projects/${id}`);
      setSelected(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project details');
    }
  }

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const created = await apiRequest<{ id: string; initialApiKey: string }>('/api/v1/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          allowedOrigins: newOrigin ? [newOrigin] : undefined,
        }),
      });
      setNewName('');
      setRevealedKey(created.initialApiKey);
      const list = await apiRequest<ProjectSummary[]>('/api/v1/projects');
      setProjects(list);
      const detail = await apiRequest<ProjectDetail>(`/api/v1/projects/${created.id}`);
      setSelected(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create project failed');
    }
  }

  async function addWebsite(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !siteOrigin.trim()) return;
    setError('');
    let hostname = '';
    try {
      hostname = new URL(siteOrigin.trim()).hostname;
    } catch {
      setError('Enter a valid URL starting with http:// or https://');
      return;
    }
    try {
      await apiRequest(`/api/v1/projects/${selected.id}/websites`, {
        method: 'POST',
        body: JSON.stringify({ name: hostname, origin: siteOrigin.trim(), environment: 'production' }),
      });
      setSiteOrigin('');
      void selectProject(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add website origin');
    }
  }

  async function createKey() {
    if (!selected) return;
    setError('');
    try {
      const res = await apiRequest<{ secretKey: string }>(`/api/v1/projects/${selected.id}/api-keys`, {
        method: 'POST',
        body: JSON.stringify({ name: `Key ${new Date().toISOString().slice(0, 10)}`, scopes: ['ingest'] }),
      });
      setRevealedKey(res.secretKey);
      void selectProject(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create API key');
    }
  }

  async function revokeKey(keyId: string) {
    if (!selected) return;
    setError('');
    try {
      await apiRequest(`/api/v1/projects/${selected.id}/api-keys/${keyId}`, { method: 'DELETE' });
      void selectProject(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke API key');
    }
  }

  return (
    <AppShell title="Projects & Authorized Origins" subtitle="Configure websites, retention policies, and scoped ingestion API keys">
      {error && (
        <div className="neo-panel border-[#FB7185]/40 p-4 mb-5 text-xs text-[#FB7185]">{error}</div>
      )}

      {revealedKey && (
        <div className="neo-surface border-[#4ADE80]/40 p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs space-y-1">
            <div className="text-[#4ADE80] font-medium">Copy your new API key now — it is shown only once:</div>
            <div className="font-mono text-[#F5F3FA] break-all">{revealedKey}</div>
          </div>
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(revealedKey)}
            className="neo-btn-secondary text-xs"
          >
            <IconCopy size={13} /> Copy
          </button>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-5">
          <form onSubmit={createProject} className="neo-surface p-5 space-y-3">
            <h2 className="text-sm font-medium">Create Project</h2>
            <input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Project name"
              className="neo-input text-xs"
            />
            <input
              type="url"
              value={newOrigin}
              onChange={(e) => setNewOrigin(e.target.value)}
              placeholder="https://app.example.com"
              className="neo-input font-mono text-xs"
            />
            <button type="submit" className="neo-btn-primary w-full text-xs">
              <IconPlus size={14} /> Create project
            </button>
          </form>

          <div className="space-y-2.5">
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => void selectProject(p.id)}
                className={`w-full text-left neo-surface p-4 transition-all ${
                  selected?.id === p.id ? 'border-[#A78BFA]/45' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[#F5F3FA] truncate">{p.name}</span>
                  {p.isDemo && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FBBF24]/15 text-[#FBBF24]">DEMO</span>
                  )}
                </div>
                <div className="text-[11px] font-mono text-[#A09DAC] mt-1">
                  {p.recordingCount} rec · {p.errorCount} err · {p.retentionDays}d retention
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-8 space-y-6">
          {!selected ? (
            <div className="neo-surface p-10 text-center text-xs text-[#A09DAC]">
              Create or select a project to manage authorized websites and ingestion keys.
            </div>
          ) : (
            <>
              <div className="neo-surface p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-medium flex items-center gap-2">
                    <IconGlobe size={16} className="text-[#A78BFA]" /> Authorized Websites
                  </h2>
                </div>
                <p className="text-xs text-[#A09DAC]">
                  BugSnap rejects ingestion batches from any origin not explicitly listed here.
                </p>
                <form onSubmit={addWebsite} className="flex gap-2.5">
                  <input
                    required
                    type="url"
                    value={siteOrigin}
                    onChange={(e) => setSiteOrigin(e.target.value)}
                    placeholder="https://staging.example.com"
                    className="neo-input font-mono text-xs flex-1"
                  />
                  <button type="submit" className="neo-btn-secondary text-xs shrink-0">
                    Add origin
                  </button>
                </form>
                <div className="space-y-2">
                  {selected.websites.map((w) => (
                    <div key={w.id} className="neo-inset px-4 py-2.5 flex items-center justify-between text-xs font-mono">
                      <span className="text-[#F5F3FA]">{w.origin}</span>
                      <span className="text-[10px] text-[#4ADE80] uppercase">{w.environment}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="neo-surface p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-medium flex items-center gap-2">
                    <IconKey size={16} className="text-[#A78BFA]" /> Ingestion API Keys
                  </h2>
                  <button type="button" onClick={() => void createKey()} className="neo-btn-secondary text-xs py-1.5">
                    <IconPlus size={13} /> Rotate / New key
                  </button>
                </div>
                <div className="space-y-2">
                  {selected.apiKeys.map((k) => (
                    <div key={k.id} className="neo-inset px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-medium text-[#F5F3FA]">{k.name}</div>
                        <div className="font-mono text-[11px] text-[#A09DAC]">{k.keyPrefix}…</div>
                      </div>
                      <div className="flex items-center gap-3">
                        {k.revokedAt ? (
                          <span className="text-[10px] text-[#FB7185] font-mono">REVOKED</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void revokeKey(k.id)}
                            className="neo-raised p-2 text-[#A09DAC] hover:text-[#FB7185]"
                            title="Revoke key"
                          >
                            <IconTrash size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}
