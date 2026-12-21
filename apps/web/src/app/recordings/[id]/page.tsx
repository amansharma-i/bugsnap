'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { IconBug, IconPause, IconPlay, IconShield } from '@/components/icons';
import { apiRequest, formatDuration } from '@/lib/api';

interface DomNode {
  tag: string;
  attrs?: Record<string, string>;
  text?: string;
  masked?: boolean;
  children?: DomNode[];
}

interface ReplayEvent {
  eventId: string;
  type: string;
  timestamp: number;
  offsetMs: number;
  url: string | null;
  level: string | null;
  message: string | null;
  selector: string | null;
  x: number | null;
  y: number | null;
  data?: Record<string, unknown>;
}

interface RecordingDetail {
  id: string;
  sessionId: string;
  projectId: string;
  projectName: string;
  status: string;
  source: string;
  pageUrl: string;
  pageTitle: string;
  viewportWidth: number;
  viewportHeight: number;
  consentGranted: boolean;
  durationMs: number;
  eventCount: number;
  errorCount: number;
  isDemo: boolean;
  errors: Array<{ id: string; level: string; message: string; stack: string | null; timestampMs: number }>;
  bugReports: Array<{ id: string; title: string; severity: string; status: string }>;
}

/** Pure React declarative DOM renderer — zero dangerouslySetInnerHTML, zero script execution */
function SafeDomRenderer({
  node,
  highlightedSelector,
}: {
  node: DomNode;
  highlightedSelector?: string | null;
}) {
  const tag = node.tag.toLowerCase();
  const idAttr = node.attrs?.id;
  const nameAttr = node.attrs?.name;
  const isHighlighted = Boolean(
    highlightedSelector &&
      ((idAttr && highlightedSelector.includes(`#${idAttr}`)) ||
        (nameAttr && highlightedSelector.includes(`name="${nameAttr}"`)))
  );

  const ring = isHighlighted ? 'ring-2 ring-[#C8430D] ring-offset-2 ring-offset-[#FFFFFF]' : '';

  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return (
      <div
        className={`rounded-[8px] px-3 py-2 text-[12px] font-mono border ${
          node.masked
            ? 'bg-[#1A1D22] border-[#1A1D22] text-[#F2F3F5]'
            : 'bg-[#F4F5F7] border-black/[0.08] text-[#14161A]'
        } ${ring}`}
      >
        <span className={`text-[10px] mr-2 ${node.masked ? 'text-[#9CA3AF]' : 'text-[#68707C]'}`}>
          {nameAttr ?? node.attrs?.type ?? tag}:
        </span>
        <span>{node.masked ? '[MASKED]' : node.text || node.attrs?.placeholder || ''}</span>
      </div>
    );
  }

  if (tag === 'button') {
    return (
      <div
        className={`inline-flex items-center px-3.5 py-2 rounded-[8px] text-[12px] font-medium bg-[#181B20] text-[#FFFFFF] ${ring}`}
      >
        {node.text || 'Button'}
      </div>
    );
  }

  if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
    return (
      <div className="text-[14px] font-medium text-[#14161A] mb-1">
        {node.text}
        {node.children?.map((c, idx) => (
          <SafeDomRenderer key={idx} node={c} highlightedSelector={highlightedSelector} />
        ))}
      </div>
    );
  }

  if (tag === 'p' || tag === 'span') {
    return <span className="text-[12px] text-[#4B505A] block">{node.text}</span>;
  }

  return (
    <div className={`space-y-2.5 ${tag === 'header' ? 'pb-2.5 border-b border-black/[0.07] flex items-center justify-between gap-3' : ''} ${tag === 'section' ? 'bg-[#F6F7F9] p-4 rounded-[10px] border border-black/[0.06]' : ''}`}>
      {node.text && <div className="text-[12px] text-[#14161A]">{node.text}</div>}
      {node.children?.map((child, i) => (
        <SafeDomRenderer key={i} node={child} highlightedSelector={highlightedSelector} />
      ))}
    </div>
  );
}

export default function RecordingReplayPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [rec, setRec] = useState<RecordingDetail | null>(null);
  const [events, setEvents] = useState<ReplayEvent[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [activeTab, setActiveTab] = useState<'console' | 'navigation' | 'details'>('console');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creatingBug, setCreatingBug] = useState(false);

  const load = useCallback(async () => {
    if (!params?.id) return;
    setLoading(true);
    setError('');
    try {
      const [detail, evRes] = await Promise.all([
        apiRequest<RecordingDetail>(`/api/v1/recordings/${params.id}`),
        apiRequest<{ events: ReplayEvent[] }>(`/api/v1/recordings/${params.id}/events`),
      ]);
      setRec(detail);
      setEvents(evRes.events);
      setCurrentIdx(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load session replay');
    } finally {
      setLoading(false);
    }
  }, [params?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!playing || events.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentIdx((idx) => {
        if (idx >= events.length - 1) {
          setPlaying(false);
          return idx;
        }
        return idx + 1;
      });
    }, Math.max(200, Math.round(900 / speed)));
    return () => clearInterval(timer);
  }, [playing, events.length, speed]);

  const snapshotNode = useMemo<DomNode | null>(() => {
    for (let i = currentIdx; i >= 0; i--) {
      const ev = events[i];
      if (ev?.type === 'full_snapshot' && ev.data && typeof ev.data.dom === 'object') {
        return ev.data.dom as DomNode;
      }
    }
    const anySnap = events.find((e) => e.type === 'full_snapshot' && e.data?.dom);
    return (anySnap?.data?.dom as DomNode) ?? null;
  }, [events, currentIdx]);

  const currentEvent = events[currentIdx];
  const activeError = useMemo(
    () =>
      events
        .slice(0, currentIdx + 1)
        .filter((e) => e.type === 'runtime_error' || e.type === 'console_error' || e.type === 'unhandled_rejection')
        .at(-1),
    [events, currentIdx]
  );

  const consoleEvents = useMemo(
    () =>
      events.filter((e) =>
        ['console_log', 'console_warn', 'console_error', 'runtime_error', 'unhandled_rejection'].includes(e.type)
      ),
    [events]
  );

  const navEvents = useMemo(
    () => events.filter((e) => e.type === 'navigation' || e.type === 'meta'),
    [events]
  );

  async function createBugFromReplay() {
    if (!rec) return;
    setCreatingBug(true);
    try {
      const firstErr = rec.errors[0];
      const created = await apiRequest<{ id: string }>('/api/v1/bugs', {
        method: 'POST',
        body: JSON.stringify({
          projectId: rec.projectId,
          recordingId: rec.id,
          title: firstErr ? firstErr.message.slice(0, 120) : `Issue observed in ${rec.sessionId}`,
          description: `Generated from session replay ${rec.sessionId} at ${rec.pageUrl}.`,
          severity: firstErr ? 'high' : 'medium',
          reproductionSteps: events
            .filter((e) => e.type === 'click' || e.type === 'navigation')
            .slice(0, 8)
            .map((e, i) => `${i + 1}. [${e.type}] ${e.selector ?? e.url ?? ''}`)
            .join('\n'),
          expectedBehavior: 'Interaction completes without runtime errors.',
          actualBehavior: firstErr?.message ?? 'Unexpected session behavior observed.',
          errorTimestampMs: firstErr?.timestampMs ?? currentEvent?.timestamp ?? null,
        }),
      });
      router.push(`/bugs/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create bug report');
    } finally {
      setCreatingBug(false);
    }
  }

  return (
    <AppShell
      title={rec ? rec.sessionId : 'Session Replay'}
      subtitle={rec ? `${rec.projectName} · ${rec.pageUrl}` : 'Event-based sandboxed replay'}
      actions={
        <div className="flex items-center gap-2.5">
          {rec?.isDemo && (
            <span className="text-[10px] px-2.5 py-1 rounded-full bg-[#FBBF24]/15 text-[#FBBF24] font-medium">
              DEMO
            </span>
          )}
          <button
            type="button"
            disabled={!rec || creatingBug}
            onClick={() => void createBugFromReplay()}
            className="neo-btn-primary text-xs"
          >
            <IconBug size={14} /> {creatingBug ? 'Creating…' : 'Create bug report'}
          </button>
        </div>
      }
    >
      {error && (
        <div className="neo-panel border-[#FB7185]/40 p-4 mb-5 text-xs text-[#FB7185]">{error}</div>
      )}

      {loading ? (
        <div className="neo-surface h-96 animate-pulse" />
      ) : rec ? (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Replay Viewport & Timeline */}
          <div className="lg:col-span-8 space-y-5">
            <div className="spatial-monitor p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between text-[12px] border-b border-white/[0.08] pb-3 gap-3">
                <div className="font-mono text-[#9CA3AF] truncate">{currentEvent?.url || rec.pageUrl}</div>
                <div className="flex items-center gap-2 shrink-0">
                  <IconShield size={13} className="text-[#4CC38A]" />
                  <span className="text-[11px] text-[#9CA3AF]">Declarative replay</span>
                </div>
              </div>

              {/* Paper viewport inset inside charcoal bezel */}
              <div className="rounded-[10px] bg-[#FFFFFF] text-[#14161A] p-5 min-h-[300px] flex flex-col justify-between relative border border-white/10">
                {snapshotNode ? (
                  <SafeDomRenderer
                    node={snapshotNode}
                    highlightedSelector={currentEvent?.selector}
                  />
                ) : (
                  <div className="text-center text-xs text-[#A09DAC] my-auto">
                    No DOM snapshot captured in this session. Inspect events &amp; console below.
                  </div>
                )}

                {/* Event overlay banner */}
                <div className="mt-5 pt-3 border-t border-white/[0.05] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-[#A78BFA]">
                    Event {currentIdx + 1}/{Math.max(1, events.length)}: {currentEvent?.type ?? '—'}
                    {currentEvent?.selector ? ` · ${currentEvent.selector}` : ''}
                  </span>
                  <span className="text-[#A09DAC]">
                    +{formatDuration(currentEvent?.offsetMs ?? 0)}
                  </span>
                </div>

                {activeError && (
                  <div className="mt-3 rounded-lg bg-[#FB7185]/12 border border-[#FB7185]/35 px-3.5 py-2 text-[11px] font-mono text-[#FB7185]">
                    {activeError.message}
                  </div>
                )}
              </div>

              {/* Playback controls + error marker timeline */}
              <div className="space-y-2.5">
                <div className="relative h-6 flex items-center">
                  <div className="w-full h-1.5 bg-white/15 rounded-full relative">
                    <div
                      className="h-full rounded-full bg-white/75"
                      style={{
                        width: `${events.length > 1 ? (currentIdx / (events.length - 1)) * 100 : 0}%`,
                      }}
                    />
                    {events.map((ev, idx) => {
                      const isErr = ev.type === 'runtime_error' || ev.type === 'console_error' || ev.type === 'unhandled_rejection';
                      if (!isErr) return null;
                      const pct = events.length > 1 ? (idx / (events.length - 1)) * 100 : 0;
                      return (
                        <button
                          key={ev.eventId}
                          type="button"
                          title={`Error at +${formatDuration(ev.offsetMs)}: ${ev.message ?? ''}`}
                          onClick={() => {
                            setPlaying(false);
                            setCurrentIdx(idx);
                          }}
                          style={{ left: `${pct}%` }}
                          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-[#F97316] ring-2 ring-[#1A1D22] cursor-pointer z-10"
                        />
                      );
                    })}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, events.length - 1)}
                    value={currentIdx}
                    onChange={(e) => {
                      setPlaying(false);
                      setCurrentIdx(Number(e.target.value));
                    }}
                    className="absolute inset-0 w-full opacity-0 cursor-pointer z-20"
                    aria-label="Session replay timeline"
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white border border-black/20 pointer-events-none z-10"
                    style={{
                      left: `${events.length > 1 ? (currentIdx / (events.length - 1)) * 100 : 0}%`,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (currentIdx >= events.length - 1) setCurrentIdx(0);
                        setPlaying((p) => !p);
                      }}
                      className="btn-ember h-8 text-[12px] px-3"
                    >
                      {playing ? <IconPause size={12} /> : <IconPlay size={12} />}
                      {playing ? 'Pause' : 'Play'}
                    </button>
                    {[0.5, 1, 2, 4].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSpeed(s)}
                        className={`text-[12px] font-mono px-2.5 py-1 rounded-[7px] transition-colors ${
                          speed === s ? 'bg-white/15 text-white' : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {s}x
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-[12px] text-[#9CA3AF]">
                    {formatDuration(currentEvent?.offsetMs ?? 0)} / {formatDuration(rec.durationMs)}
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Inspector Tabs */}
            <div className="neo-surface p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-white/[0.06] pb-3">
                {[
                  { id: 'console', label: `Console & Errors (${consoleEvents.length})` },
                  { id: 'navigation', label: `Navigation (${navEvents.length})` },
                  { id: 'details', label: 'Selected Event JSON' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id as typeof activeTab)}
                    className={`text-xs px-3 py-1.5 rounded-lg transition-colors ${
                      activeTab === tab.id ? 'neo-inset text-[#A78BFA] font-medium' : 'text-[#A09DAC] hover:text-[#F5F3FA]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {activeTab === 'console' && (
                <div className="neo-inset p-3 space-y-2 max-h-64 overflow-y-auto font-mono text-[11px]">
                  {consoleEvents.length === 0 ? (
                    <div className="text-[#A09DAC] py-4 text-center">No console logs or errors captured.</div>
                  ) : (
                    consoleEvents.map((ev) => {
                      const idx = events.findIndex((x) => x.eventId === ev.eventId);
                      const tone =
                        ev.type === 'console_warn'
                          ? 'text-[#FBBF24]'
                          : ev.type === 'console_log'
                          ? 'text-[#A09DAC]'
                          : 'text-[#FB7185]';
                      return (
                        <button
                          key={ev.eventId}
                          type="button"
                          onClick={() => {
                            setPlaying(false);
                            setCurrentIdx(idx);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#242430] flex gap-3"
                        >
                          <span className="text-[#6E6B7B] shrink-0">+{formatDuration(ev.offsetMs)}</span>
                          <span className={tone}>{ev.message || ev.type}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {activeTab === 'navigation' && (
                <div className="neo-inset p-3 space-y-2 font-mono text-[11px]">
                  {navEvents.map((ev) => (
                    <div key={ev.eventId} className="flex gap-3 px-2 py-1.5">
                      <span className="text-[#6E6B7B] shrink-0">+{formatDuration(ev.offsetMs)}</span>
                      <span className="text-[#A78BFA] shrink-0">{ev.type}</span>
                      <span className="text-[#F5F3FA] truncate">{ev.url || ev.message}</span>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'details' && (
                <pre className="neo-inset p-4 text-[11px] font-mono text-[#A09DAC] overflow-x-auto max-h-64">
                  {JSON.stringify(currentEvent ?? {}, null, 2)}
                </pre>
              )}
            </div>
          </div>

          {/* Right Event Stream & Linked Bugs */}
          <div className="lg:col-span-4 space-y-5">
            <div className="neo-surface p-5 space-y-3">
              <h2 className="text-sm font-medium text-[#F5F3FA]">Event Timeline</h2>
              <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
                {events.map((ev, idx) => {
                  const isErr = ev.type === 'runtime_error' || ev.type === 'console_error' || ev.type === 'unhandled_rejection';
                  return (
                    <button
                      key={ev.eventId}
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setCurrentIdx(idx);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-all ${
                        idx === currentIdx
                          ? 'neo-inset border border-[#A78BFA]/35'
                          : 'hover:bg-[#242430]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-mono text-[11px] ${isErr ? 'text-[#FB7185]' : ev.type === 'input_masked' ? 'text-[#4ADE80]' : 'text-[#A78BFA]'}`}>
                          {ev.type}
                        </span>
                        <span className="font-mono text-[10px] text-[#6E6B7B]">+{formatDuration(ev.offsetMs)}</span>
                      </div>
                      {(ev.message || ev.selector) && (
                        <div className="text-[11px] text-[#A09DAC] truncate mt-0.5 font-mono">
                          {ev.message || ev.selector}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="neo-surface p-5 space-y-3">
              <h2 className="text-sm font-medium text-[#F5F3FA]">Linked Bug Reports</h2>
              {rec.bugReports.length === 0 ? (
                <p className="text-xs text-[#A09DAC]">No bug reports linked to this session yet.</p>
              ) : (
                <div className="space-y-2">
                  {rec.bugReports.map((b) => (
                    <Link key={b.id} href={`/bugs/${b.id}`} className="neo-panel block p-3 hover:border-[#A78BFA]/30">
                      <div className="text-xs font-medium text-[#F5F3FA]">{b.title}</div>
                      <div className="text-[10px] font-mono text-[#A09DAC] mt-1 uppercase">
                        {b.severity} · {b.status}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
