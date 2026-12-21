'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { IconPlus, IconSearch } from '@/components/icons';
import { apiRequest, formatRelativeTime } from '@/lib/api';

interface BugItem {
  id: string;
  projectId: string;
  projectName: string;
  recordingId: string | null;
  title: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: string;
  assigneeName: string | null;
  commentCount: number;
  attachmentCount: number;
  isDemo: boolean;
  createdAt: string;
}

interface ProjectOption {
  id: string;
  name: string;
}

const SEV_STYLE: Record<string, string> = {
  critical: 'bg-[#FB7185]/18 text-[#FB7185]',
  high: 'bg-[#FBBF24]/18 text-[#FBBF24]',
  medium: 'bg-[#A78BFA]/18 text-[#A78BFA]',
  low: 'bg-[#4ADE80]/15 text-[#4ADE80]',
};

export default function BugsPage() {
  const { activeOrg } = useAuth();
  const [bugs, setBugs] = useState<BugItem[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState({
    projectId: '',
    title: '',
    description: '',
    severity: 'medium',
    reproductionSteps: '',
    expectedBehavior: '',
    actualBehavior: '',
  });

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ limit: '50' });
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const [bugRes, prjRes] = await Promise.all([
        apiRequest<{ items: BugItem[] }>(`/api/v1/bugs?${qs.toString()}`),
        apiRequest<ProjectOption[]>('/api/v1/projects'),
      ]);
      setBugs(bugRes.items);
      setProjects(prjRes);
      setForm((prev) => ({ ...prev, projectId: prev.projectId || prjRes[0]?.id || '' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bug reports');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, search, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/v1/bugs', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setShowCreate(false);
      setForm((prev) => ({
        ...prev,
        title: '',
        description: '',
        reproductionSteps: '',
        expectedBehavior: '',
        actualBehavior: '',
      }));
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create bug report');
    }
  }

  return (
    <AppShell
      title="Bug Reports"
      subtitle="Structured investigation tickets linked to session replays and signed attachments"
      actions={
        <button type="button" onClick={() => setShowCreate((s) => !s)} className="neo-btn-primary text-xs">
          <IconPlus size={14} /> {showCreate ? 'Close form' : 'New bug report'}
        </button>
      }
    >
      {error && (
        <div className="neo-panel border-[#FB7185]/40 p-4 mb-5 text-xs text-[#FB7185]">{error}</div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="neo-surface p-6 mb-6 space-y-4">
          <h2 className="text-sm font-medium text-[#F5F3FA]">Create Bug Report</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs text-[#A09DAC]">Project</label>
              <select
                required
                value={form.projectId}
                onChange={(e) => setForm({ ...form, projectId: e.target.value })}
                className="neo-input"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[var(--surface-solid)] text-[var(--text-primary)]">{p.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#A09DAC]">Severity</label>
              <select
                value={form.severity}
                onChange={(e) => setForm({ ...form, severity: e.target.value })}
                className="neo-input"
              >
                {['low', 'medium', 'high', 'critical'].map((s) => (
                  <option key={s} value={s} className="bg-[var(--surface-solid)] text-[var(--text-primary)]">{s}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[#A09DAC]">Title</label>
            <input
              required
              minLength={3}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Checkout throws TypeError when coupon applied"
              className="neo-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[#A09DAC]">Description</label>
            <textarea
              required
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="neo-input"
            />
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs text-[#A09DAC]">Reproduction Steps</label>
              <textarea rows={2} value={form.reproductionSteps} onChange={(e) => setForm({ ...form, reproductionSteps: e.target.value })} className="neo-input" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#A09DAC]">Expected Behavior</label>
              <textarea rows={2} value={form.expectedBehavior} onChange={(e) => setForm({ ...form, expectedBehavior: e.target.value })} className="neo-input" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#A09DAC]">Actual Behavior</label>
              <textarea rows={2} value={form.actualBehavior} onChange={(e) => setForm({ ...form, actualBehavior: e.target.value })} className="neo-input" />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="neo-btn-secondary text-xs">
              Cancel
            </button>
            <button type="submit" disabled={!form.projectId} className="neo-btn-primary text-xs">
              Save report
            </button>
          </div>
        </form>
      )}

      {/* Filter bar */}
      <div className="neo-surface p-4 mb-6 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <IconSearch size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6B7B]" />
          <input
            type="text"
            placeholder="Search bug reports…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="neo-input pl-9"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="neo-input w-auto">
          <option value="all" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">All statuses</option>
          {['open', 'investigating', 'in_progress', 'resolved', 'closed', 'wont_fix'].map((s) => (
            <option key={s} value={s} className="bg-[var(--surface-solid)] text-[var(--text-primary)]">{s.replace('_', ' ')}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <div key={i} className="neo-surface h-20 animate-pulse" />)}
        </div>
      ) : bugs.length === 0 ? (
        <div className="neo-surface p-10 text-center text-xs text-[#A09DAC]">
          No bug reports found. Create one directly or from a session replay.
        </div>
      ) : (
        <div className="space-y-3">
          {bugs.map((b) => (
            <Link
              key={b.id}
              href={`/bugs/${b.id}`}
              className="neo-surface px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:border-[#A78BFA]/30 transition-colors"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono uppercase font-medium ${SEV_STYLE[b.severity]}`}>
                    {b.severity}
                  </span>
                  <span className="text-sm font-medium text-[#F5F3FA] truncate">{b.title}</span>
                  {b.isDemo && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FBBF24]/15 text-[#FBBF24]">DEMO</span>
                  )}
                </div>
                <div className="text-xs text-[#A09DAC] flex flex-wrap items-center gap-3">
                  <span>{b.projectName}</span>
                  <span>Status: <span className="text-[#F5F3FA] capitalize">{b.status.replace('_', ' ')}</span></span>
                  <span>Assignee: {b.assigneeName ?? 'Unassigned'}</span>
                </div>
              </div>
              <div className="flex items-center gap-4 text-[11px] font-mono text-[#A09DAC] shrink-0">
                <span>{b.commentCount} cmt</span>
                <span>{b.attachmentCount} file</span>
                <span>{formatRelativeTime(b.createdAt)}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  );
}
