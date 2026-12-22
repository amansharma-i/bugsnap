'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { BugsnapLogoMark, IconCheck, IconShield } from '@/components/icons';
import { SpatialAmbientBackdrop } from '@/components/SpatialMotion';
import { API_BASE, apiRequest } from '@/lib/api';
import { playSound } from '@/lib/sound';

interface InvitePreview {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string;
  orgName: string;
  orgLogoUrl: string;
  inviterName: string;
}

function InviteInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const { user, loading, refreshMe, switchOrg } = useAuth();

  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    if (!token) {
      setErr('Missing invitation token.');
      return;
    }
    apiRequest<InvitePreview>(`/api/v1/orgs/invitations/preview?token=${encodeURIComponent(token)}`, {
      skipAuthRefresh: true,
    })
      .then(setPreview)
      .catch((e) => setErr(e instanceof Error ? e.message : 'Invitation not found'));
  }, [token]);

  async function acceptInvite() {
    if (!token) return;
    setBusy(true);
    setErr('');
    try {
      const res = await apiRequest<{ organizationId: string; role: string }>('/api/v1/orgs/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      await refreshMe();
      switchOrg(res.organizationId);
      playSound('success');
      setJoined(true);
      setTimeout(() => router.push('/team'), 900);
    } catch (e) {
      playSound('error');
      setErr(e instanceof Error ? e.message : 'Unable to accept invitation');
    } finally {
      setBusy(false);
    }
  }

  const nextParam = encodeURIComponent(`/invite?token=${encodeURIComponent(token)}`);
  const logoSrc = preview?.orgLogoUrl
    ? preview.orgLogoUrl.startsWith('http')
      ? preview.orgLogoUrl
      : `${API_BASE}${preview.orgLogoUrl}`
    : '';

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text-primary)] relative flex items-center justify-center p-6 overflow-x-clip">
      <SpatialAmbientBackdrop />
      <div className="w-full max-w-md space-y-6 relative z-10">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-3">
            <BugsnapLogoMark size={44} />
            <span className="text-[20px] font-semibold tracking-tight">BugSnap</span>
          </Link>
        </div>

        <div className="neo-surface p-6 sm:p-7 space-y-5">
          {err && (
            <div className="rounded-xl bg-[var(--status-error-bg)] border border-[var(--status-error)]/35 px-3.5 py-2.5 text-xs text-[var(--status-error)]">
              {err}
            </div>
          )}

          {joined ? (
            <div className="text-center space-y-3 py-4">
              <div className="w-12 h-12 rounded-full bg-[var(--status-success-bg)] text-[var(--status-success)] mx-auto flex items-center justify-center">
                <IconCheck size={22} />
              </div>
              <h1 className="text-[18px] font-medium">Joined {preview?.orgName}</h1>
              <p className="text-xs text-[var(--text-secondary)]">Redirecting to your workspace…</p>
            </div>
          ) : preview ? (
            <>
              <div className="flex items-center gap-3.5">
                {logoSrc ? (
                  <img
                    src={logoSrc}
                    alt={preview.orgName}
                    className="w-12 h-12 rounded-xl object-cover border border-[var(--border-strong)] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl neo-inset flex items-center justify-center text-sm font-semibold text-[var(--accent-primary)] shrink-0">
                    {preview.orgName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-[12px] text-[var(--text-muted)]">Workspace invitation</div>
                  <h1 className="text-[18px] font-semibold truncate">{preview.orgName}</h1>
                </div>
              </div>

              <div className="neo-inset p-4 rounded-xl space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Invited by</span>
                  <span className="font-medium text-[var(--text-primary)]">{preview.inviterName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Invited email</span>
                  <span className="font-mono text-[var(--text-primary)] truncate">{preview.email}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Assigned role</span>
                  <span className="font-mono uppercase text-[var(--accent-primary)]">{preview.role}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Status</span>
                  <span className="font-mono capitalize text-[var(--text-primary)]">{preview.status}</span>
                </div>
              </div>

              {preview.status !== 'pending' ? (
                <div className="text-xs text-[var(--status-warning)] text-center py-2">
                  This invitation is {preview.status} and can no longer be accepted.
                </div>
              ) : loading ? (
                <div className="text-xs text-[var(--text-muted)] text-center py-2">Checking session…</div>
              ) : user ? (
                <div className="space-y-3">
                  {user.email.toLowerCase() !== preview.email.toLowerCase() && (
                    <div className="rounded-xl bg-[var(--status-warning-bg)] border border-[var(--status-warning)]/35 px-3.5 py-2.5 text-xs text-[var(--status-warning)] flex items-start gap-2">
                      <IconShield size={14} className="shrink-0 mt-0.5" />
                      <span>
                        Signed in as <strong>{user.email}</strong>, but this invite is for <strong>{preview.email}</strong>.
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void acceptInvite()}
                    className="btn-ember w-full h-10 text-[13px]"
                  >
                    {busy ? 'Joining workspace…' : `Accept & join ${preview.orgName}`}
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <Link href={`/login?next=${nextParam}`} className="btn-ember w-full h-10 text-[13px]">
                    Sign in to accept
                  </Link>
                  <Link href={`/register?next=${nextParam}`} className="neo-btn-secondary w-full h-10 text-[13px]">
                    Create account with {preview.email}
                  </Link>
                </div>
              )}
            </>
          ) : (
            !err && <div className="text-xs text-[var(--text-muted)] text-center py-6">Loading invitation…</div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--bg)]" />}>
      <InviteInner />
    </Suspense>
  );
}
