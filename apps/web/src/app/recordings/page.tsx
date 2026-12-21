'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { IconClock, IconPlus, IconSearch, IconTrash } from '@/components/icons';
import { apiRequest, formatDuration, formatRelativeTime } from '@/lib/api';

interface RecordingItem {
  id: string;
  sessionId: string;
  projectName: string;
  status: string;
  source: string;
  pageUrl: string;
  pageTitle: string;
  durationMs: number;
  eventCount: number;
  errorCount: number;
  isDemo: boolean;
  createdAt: string;
}

interface ListRes {
  items: RecordingItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export default function RecordingsPage() {
  const { activeOrg } = useAuth();
  const [data, setData] = useState<ListRes | null>(null);
  const [search, setSearch] = useState('');
  const [hasErrors, setHasErrors] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) qs.set('search', search.trim());
      if (hasErrors !== 'all') qs.set('hasErrors', hasErrors);
      const res = await apiRequest<ListRes>(`/api/v1/recordings?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load recordings');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, page, search, hasErrors]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleDelete(id: string) {
    if (!confirm('Permanently delete this recording and its stored batches?')) return;
    try {
      await apiRequest(`/api/v1/recordings/${id}`, { method: 'DELETE' });
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  return (
    <AppShell
      title="Recordings"
      subtitle="Explore consent-granted sessions, filter by runtime errors, and launch replay"
      actions={
        <Link href="/sdk-lab" className="neo-btn-primary text-xs">
          <IconPlus size={14} /> New SDK capture
        </Link>
      }
    >
      {/* Filters */}
      <div className="neo-surface p-4 mb-6 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <IconSearch size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6B7B]" />
          <input
            type="text"
            placeholder="Search by session ID, URL, or page title…"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            className="neo-input pl-9"
          />
        </div>
        <select
          value={hasErrors}
          onChange={(e) => {
            setPage(1);
            setHasErrors(e.target.value);
          }}
          className="neo-input w-auto"
        >
          <option value="all" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">All sessions</option>
          <option value="true" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">With errors</option>
          <option value="false" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">Clean only</option>
        </select>
      </div>

      {error && (
        <div className="neo-panel border-[#FB7185]/40 p-4 mb-5 text-xs text-[#FB7185]">{error}</div>
      )}

      {loading && !data ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <div key={i} className="neo-surface h-20 animate-pulse" />)}
        </div>
      ) : data && data.items.length === 0 ? (
        <div className="neo-surface p-12 text-center space-y-3">
          <h3 className="text-[15px] font-medium text-[var(--text-primary)]">No recordings match this filter</h3>
          <p className="text-[13px] text-[var(--text-secondary)] max-w-md mx-auto">
            Capture a consent-gated session inside the SDK lab or install `@bugsnap/sdk` on an authorized origin.
          </p>
          <div className="pt-1">
            <Link href="/sdk-lab" className="btn-ember text-[13px]">
              Open SDK lab
            </Link>
          </div>
        </div>
      ) : data ? (
        <div className="space-y-3">
          {data.items.map((r) => (
            <div key={r.id} className="neo-surface px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/recordings/${r.id}`}
                    className="font-mono text-sm font-medium text-[#F5F3FA] hover:text-[#A78BFA]"
                  >
                    {r.sessionId}
                  </Link>
                  {r.isDemo && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FBBF24]/15 text-[#FBBF24] font-medium">
                      DEMO
                    </span>
                  )}
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#292936] text-[#A09DAC] capitalize">
                    {r.source}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#292936] text-[#A09DAC]">
                    {r.projectName}
                  </span>
                </div>
                <div className="text-xs text-[#A09DAC] truncate mt-1 font-mono">{r.pageUrl}</div>
              </div>

              <div className="flex items-center gap-5 text-xs font-mono">
                <span className={r.errorCount > 0 ? 'text-[#FB7185]' : 'text-[#4ADE80]'}>
                  {r.errorCount} err
                </span>
                <span className="text-[#A09DAC]">{r.eventCount} evt</span>
                <span className="text-[#A09DAC] flex items-center gap-1">
                  <IconClock size={13} /> {formatDuration(r.durationMs)}
                </span>
                <span className="text-[#6E6B7B] hidden lg:inline">{formatRelativeTime(r.createdAt)}</span>
                <Link href={`/recordings/${r.id}`} className="neo-btn-secondary text-xs py-1.5 px-3">
                  Replay
                </Link>
                <button
                  type="button"
                  onClick={() => void handleDelete(r.id)}
                  title="Delete recording"
                  className="neo-raised p-2 text-[#A09DAC] hover:text-[#FB7185]"
                >
                  <IconTrash size={14} />
                </button>
              </div>
            </div>
          ))}

          {data.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 text-xs text-[#A09DAC]">
              <span>
                Page {data.pagination.page} of {data.pagination.totalPages} ({data.pagination.total} total)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="neo-btn-secondary text-xs py-1.5 px-3 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= data.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="neo-btn-secondary text-xs py-1.5 px-3 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </AppShell>
  );
}
