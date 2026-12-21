'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { IconReplay } from '@/components/icons';
import { API_BASE, apiRequest, formatRelativeTime } from '@/lib/api';

interface BugDetail {
  id: string;
  projectName: string;
  recordingId: string | null;
  title: string;
  description: string;
  severity: string;
  status: string;
  reproductionSteps: string;
  expectedBehavior: string;
  actualBehavior: string;
  reporterName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  isDemo: boolean;
  createdAt: string;
  comments: Array<{ id: string; body: string; authorName: string; createdAt: string }>;
  attachments: Array<{ id: string; filename: string; mimeType: string; byteSize: number; downloadUrl: string }>;
}

interface Member {
  userId: string;
  name: string;
  email: string;
}

export default function BugDetailPage() {
  const params = useParams<{ id: string }>();
  const [bug, setBug] = useState<BugDetail | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    if (!params?.id) return;
    try {
      const [detail, mems] = await Promise.all([
        apiRequest<BugDetail>(`/api/v1/bugs/${params.id}`),
        apiRequest<Member[]>('/api/v1/orgs/members'),
      ]);
      setBug(detail);
      setMembers(mems);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load bug report');
    }
  }, [params?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function patchBug(updates: Record<string, unknown>) {
    if (!bug) return;
    try {
      await apiRequest(`/api/v1/bugs/${bug.id}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  }

  async function postComment(e: React.FormEvent) {
    e.preventDefault();
    if (!bug || !commentBody.trim()) return;
    try {
      await apiRequest(`/api/v1/bugs/${bug.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentBody.trim() }),
      });
      setCommentBody('');
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Comment failed');
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !bug) return;
    setUploading(true);
    setError('');
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (const b of bytes) binary += String.fromCharCode(b);
      const base64 = btoa(binary);
      const safeName = file.name.replace(/[^A-Za-z0-9._ -]/g, '_');
      await apiRequest(`/api/v1/bugs/${bug.id}/attachments`, {
        method: 'POST',
        body: JSON.stringify({
          filename: safeName,
          mimeType: file.type || 'text/plain',
          contentBase64: base64,
        }),
      });
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attachment upload failed');
    } finally {
      setUploading(false);
    }
  }

  return (
    <AppShell
      title={bug?.title ?? 'Bug Report'}
      subtitle={bug ? `${bug.projectName} · Reported by ${bug.reporterName}` : ''}
      actions={
        bug?.recordingId ? (
          <Link href={`/recordings/${bug.recordingId}`} className="neo-btn-primary text-xs">
            <IconReplay size={14} /> Open Replay
          </Link>
        ) : undefined
      }
    >
      {error && (
        <div className="neo-panel border-[#FB7185]/40 p-4 mb-5 text-xs text-[#FB7185]">{error}</div>
      )}

      {!bug ? (
        <div className="neo-surface h-64 animate-pulse" />
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-6">
            <div className="neo-surface p-6 space-y-4">
              <h2 className="text-sm font-medium text-[#F5F3FA]">Description</h2>
              <p className="text-sm text-[#A09DAC] whitespace-pre-wrap leading-relaxed">{bug.description}</p>

              <div className="grid sm:grid-cols-2 gap-4 pt-3">
                <div className="neo-inset p-4 space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-[#4ADE80]">Expected behavior</div>
                  <div className="text-xs text-[#F5F3FA] whitespace-pre-wrap">{bug.expectedBehavior || '—'}</div>
                </div>
                <div className="neo-inset p-4 space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-[#FB7185]">Actual behavior</div>
                  <div className="text-xs text-[#F5F3FA] whitespace-pre-wrap">{bug.actualBehavior || '—'}</div>
                </div>
              </div>

              {bug.reproductionSteps && (
                <div className="neo-inset p-4 space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-[#A78BFA]">Reproduction steps</div>
                  <pre className="text-xs font-mono text-[#F5F3FA] whitespace-pre-wrap">{bug.reproductionSteps}</pre>
                </div>
              )}
            </div>

            {/* Comments */}
            <div className="neo-surface p-6 space-y-4">
              <h2 className="text-sm font-medium text-[#F5F3FA]">Comments ({bug.comments.length})</h2>
              <div className="space-y-3">
                {bug.comments.map((c) => (
                  <div key={c.id} className="neo-inset p-4 space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="font-medium text-[#F5F3FA]">{c.authorName}</span>
                      <span className="text-[#6E6B7B]">{formatRelativeTime(c.createdAt)}</span>
                    </div>
                    <p className="text-xs text-[#A09DAC] whitespace-pre-wrap">{c.body}</p>
                  </div>
                ))}
              </div>
              <form onSubmit={postComment} className="space-y-2.5 pt-2">
                <textarea
                  rows={2}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Add investigation notes…"
                  className="neo-input"
                />
                <button type="submit" className="neo-btn-primary text-xs">
                  Post comment
                </button>
              </form>
            </div>
          </div>

          <div className="lg:col-span-4 space-y-5">
            <div className="neo-surface p-5 space-y-4">
              <h2 className="text-sm font-medium text-[#F5F3FA]">Triage</h2>
              <div className="space-y-1.5">
                <label className="text-xs text-[#A09DAC]">Status</label>
                <select
                  value={bug.status}
                  onChange={(e) => void patchBug({ status: e.target.value })}
                  className="neo-input"
                >
                  {['open', 'investigating', 'in_progress', 'resolved', 'closed', 'wont_fix'].map((s) => (
                    <option key={s} value={s} className="bg-[var(--surface-solid)] text-[var(--text-primary)]">{s.replace('_', ' ')}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[#A09DAC]">Severity</label>
                <select
                  value={bug.severity}
                  onChange={(e) => void patchBug({ severity: e.target.value })}
                  className="neo-input"
                >
                  {['low', 'medium', 'high', 'critical'].map((s) => (
                    <option key={s} value={s} className="bg-[var(--surface-solid)] text-[var(--text-primary)]">{s}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[#A09DAC]">Assignee</label>
                <select
                  value={bug.assigneeId ?? ''}
                  onChange={(e) => void patchBug({ assigneeId: e.target.value || null })}
                  className="neo-input"
                >
                  <option value="" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId} className="bg-[var(--surface-solid)] text-[var(--text-primary)]">{m.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="neo-surface p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-[#F5F3FA]">Attachments</h2>
                <label className="neo-btn-secondary text-[11px] py-1 px-2.5 cursor-pointer">
                  {uploading ? 'Uploading…' : 'Upload'}
                  <input type="file" className="hidden" onChange={handleFileUpload} accept=".png,.jpg,.jpeg,.webp,.txt,.json,.pdf" />
                </label>
              </div>
              <p className="text-[11px] text-[#6E6B7B]">
                Protected by short-lived 5-minute HMAC-signed URLs.
              </p>
              {bug.attachments.length === 0 ? (
                <div className="text-xs text-[#A09DAC]">No files attached.</div>
              ) : (
                <div className="space-y-2">
                  {bug.attachments.map((a) => (
                    <a
                      key={a.id}
                      href={`${API_BASE}${a.downloadUrl}`}
                      target="_blank"
                      rel="noreferrer"
                      className="neo-inset px-3 py-2 flex items-center justify-between text-xs hover:border-[#A78BFA]/30"
                    >
                      <span className="truncate font-mono text-[#F5F3FA]">{a.filename}</span>
                      <span className="text-[10px] text-[#A09DAC] shrink-0">{Math.ceil(a.byteSize / 1024)} KB</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
