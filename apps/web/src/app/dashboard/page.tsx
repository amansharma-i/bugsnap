'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { usePreferences } from '@/components/PreferencesProvider';
import { AnimatedNumber, SpatialSpotlightCard } from '@/components/SpatialMotion';
import { IconPlus } from '@/components/icons';
import { apiRequest, formatDuration, formatRelativeTime } from '@/lib/api';

interface DashboardData {
  metrics: {
    totalRecordings: number;
    totalErrors: number;
    activeProjects: number;
    openBugs: number;
    hasDemoData: boolean;
  };
  trends: Array<{ date: string; errors: number; recordings: number }>;
  recentRecordings: Array<{
    id: string;
    sessionId: string;
    projectName: string;
    status: string;
    source: string;
    pageUrl: string;
    durationMs: number;
    eventCount: number;
    errorCount: number;
    isDemo: boolean;
    createdAt: string;
  }>;
  activity: Array<{
    id: string;
    action: string;
    resourceType: string;
    actorName: string;
    createdAt: string;
  }>;
  queue: {
    pending: number;
    processing: number;
    done: number;
    dead: number;
    maxDepth: number;
  };
}

interface SystemStatus {
  status: string;
  database: { status: string; engine: string };
  storage: { status: string; driver: string };
}

export default function DashboardPage() {
  const { activeOrg } = useAuth();
  const { resolvedTheme } = usePreferences();
  const [data, setData] = useState<DashboardData | null>(null);
  const [sys, setSys] = useState<SystemStatus | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError('');
    try {
      const [stats, status] = await Promise.all([
        apiRequest<DashboardData>('/api/v1/dashboard/stats'),
        apiRequest<SystemStatus>('/api/v1/system/status'),
      ]);
      setData(stats);
      setSys(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [activeOrg]);

  useEffect(() => {
    void load();
  }, [load]);

  const isDark = resolvedTheme === 'spatial-dark';
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(18,20,24,0.07)';
  const tickColor = isDark ? '#7C8492' : '#666E7C';
  const recStroke = isDark ? '#9BA3B0' : '#374151';
  const errStroke = isDark ? '#F97316' : '#C8430D';

  return (
    <AppShell
      title="Overview"
      subtitle="Last 7 days from workspace database"
      actions={
        <Link href="/sdk-lab" className="btn-ember h-9 px-3.5 text-[13px]">
          <IconPlus size={14} strokeWidth={1.7} /> Record session
        </Link>
      }
    >
      {error && (
        <div role="alert" className="neo-surface border-[var(--status-error)]/35 p-4 mb-6 flex items-center justify-between text-[13px] text-[var(--status-error)]">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="neo-btn-secondary h-8 px-3 text-[13px]">
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="neo-surface h-28 opacity-60" />
          ))}
        </div>
      ) : data ? (
        <div className="space-y-6">
          {/* 4 Spatial KPI Cards with smooth numeric tweening & spotlight sheen */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Recordings', value: data.metrics.totalRecordings, note: data.metrics.hasDemoData ? 'Includes demo data' : 'All sources' },
              { label: 'Captured errors', value: data.metrics.totalErrors, note: 'Indexed from replay', accent: data.metrics.totalErrors > 0 },
              { label: 'Active projects', value: data.metrics.activeProjects, note: 'Authorized origins' },
              { label: 'Open bug reports', value: data.metrics.openBugs, note: 'In triage or progress' },
            ].map((m, idx) => (
              <SpatialSpotlightCard key={m.label} delay={idx * 0.04} className="p-5 hover:-translate-y-0.5">
                <div className="text-[13px] text-[var(--text-secondary)]">{m.label}</div>
                <div
                  className={`text-[32px] font-medium tracking-[-0.025em] leading-none mt-2.5 ${
                    m.accent ? 'ember-gradient-text' : 'text-[var(--text-primary)]'
                  }`}
                >
                  <AnimatedNumber value={m.value} />
                </div>
                <div className="text-[12px] text-[var(--text-muted)] mt-2.5">{m.note}</div>
              </SpatialSpotlightCard>
            ))}
          </div>

          {/* Main AreaChart with soft ember glow + System Status */}
          <div className="grid lg:grid-cols-12 gap-5">
            <SpatialSpotlightCard delay={0.12} className="lg:col-span-8 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                <div>
                  <h2 className="text-[15px] font-medium text-[var(--text-primary)]">Sessions and errors</h2>
                  <p className="text-[12px] text-[var(--text-muted)] mt-0.5">Daily counts from the past 7 days</p>
                </div>
                <div className="flex items-center gap-4 text-[12px] text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-[2px] rounded-full" style={{ backgroundColor: recStroke }} />
                    Recordings
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-[2px] rounded-full ember-led" style={{ backgroundColor: errStroke }} />
                    Errors
                  </span>
                </div>
              </div>
              <div className="h-[296px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.trends} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="spatialRecGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={recStroke} stopOpacity={isDark ? 0.22 : 0.14} />
                        <stop offset="95%" stopColor={recStroke} stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="spatialErrGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={errStroke} stopOpacity={0.34} />
                        <stop offset="95%" stopColor={errStroke} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="date"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      tickFormatter={(v) => String(v).slice(5)}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 12 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#171B22' : '#FFFFFF',
                        border: `1px solid ${gridColor}`,
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: isDark ? '#F3F4F6' : '#121418',
                        boxShadow: '0 14px 34px -10px rgba(17,19,24,0.28)',
                      }}
                    />
                    <Area type="monotone" dataKey="recordings" stroke={recStroke} fill="url(#spatialRecGrad)" strokeWidth={1.75} />
                    <Area type="monotone" dataKey="errors" stroke={errStroke} fill="url(#spatialErrGrad)" strokeWidth={2.2} dot={{ r: 3, fill: errStroke }} activeDot={{ r: 5, fill: errStroke }} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </SpatialSpotlightCard>

            <SpatialSpotlightCard delay={0.16} className="lg:col-span-4 p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-medium text-[var(--text-primary)]">System status</h2>
                <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--status-success)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-success)]" />
                  {sys?.status ?? 'operational'}
                </span>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] text-[13px] flex-1">
                {[
                  ['Database', sys?.database.engine ?? 'sqlite-wal'],
                  ['Object store', sys?.storage.driver ?? 'local'],
                  ['Queue depth', `${data.queue.pending + data.queue.processing} / ${data.queue.maxDepth}`],
                  ['Processed jobs', String(data.queue.done)],
                  ['Dead-letter jobs', String(data.queue.dead)],
                ].map(([label, value]) => (
                  <div key={label} className="h-11 flex items-center justify-between gap-3">
                    <span className="text-[var(--text-secondary)]">{label}</span>
                    <span className="font-mono text-[12px] text-[var(--text-primary)] truncate max-w-[160px]">
                      {value}
                    </span>
                  </div>
                ))}
              </div>

              <p className="text-[12px] text-[var(--text-muted)]">
                Idempotent ingestion and queue backpressure active
              </p>
            </SpatialSpotlightCard>
          </div>

          <div className="grid lg:grid-cols-12 gap-5">
            <SpatialSpotlightCard delay={0.2} className="lg:col-span-7 p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-[15px] font-medium text-[var(--text-primary)]">Recent recordings</h2>
                <Link href="/recordings" className="text-[13px] text-[var(--accent-primary)] hover:underline">
                  View all
                </Link>
              </div>
              {data.recentRecordings.length === 0 ? (
                <div className="py-10 text-center text-[13px] text-[var(--text-muted)]">
                  No recordings yet. Capture a session in the SDK lab.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.recentRecordings.map((r) => (
                    <Link
                      key={r.id}
                      href={`/recordings/${r.id}`}
                      className="py-3 flex items-center justify-between gap-3 hover:bg-[var(--surface-inset)] -mx-2 px-2 rounded-[9px] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[13px] font-medium text-[var(--text-primary)] truncate">
                            {r.sessionId}
                          </span>
                          {r.isDemo && (
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">Demo</span>
                          )}
                        </div>
                        <div className="text-[12px] text-[var(--text-muted)] truncate mt-0.5">{r.pageUrl}</div>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 font-mono text-[12px]">
                        <span className={r.errorCount > 0 ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'}>
                          {r.errorCount} err
                        </span>
                        <span className="text-[var(--text-secondary)] w-12 text-right">{formatDuration(r.durationMs)}</span>
                        <span className="text-[var(--text-muted)] hidden sm:inline w-14 text-right">
                          {formatRelativeTime(r.createdAt)}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </SpatialSpotlightCard>

            <SpatialSpotlightCard delay={0.24} className="lg:col-span-5 p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-[15px] font-medium text-[var(--text-primary)]">Workspace activity</h2>
                <Link href="/team" className="text-[13px] text-[var(--accent-primary)] hover:underline">
                  Audit log
                </Link>
              </div>
              {data.activity.length === 0 ? (
                <div className="text-[13px] text-[var(--text-muted)] py-8 text-center">No activity logged yet.</div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.activity.map((a) => (
                    <div key={a.id} className="py-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-[12px] text-[var(--text-primary)] truncate">{a.action}</div>
                        <div className="text-[12px] text-[var(--text-muted)] truncate">
                          {a.actorName} · {a.resourceType}
                        </div>
                      </div>
                      <span className="font-mono text-[12px] text-[var(--text-muted)] shrink-0">
                        {formatRelativeTime(a.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SpatialSpotlightCard>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
