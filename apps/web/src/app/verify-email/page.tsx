'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { BugsnapLogoMark, IconCheck, IconShield } from '@/components/icons';
import { SpatialAmbientBackdrop } from '@/components/SpatialMotion';
import { apiRequest } from '@/lib/api';
import { playSound } from '@/lib/sound';

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return '/dashboard';
  }
  return raw;
}

function VerifyEmailInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = safeNextPath(searchParams.get('next'));
  const { user, loading, refreshMe } = useAuth();

  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await apiRequest('/api/v1/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      await refreshMe();
      playSound('success');
      setNotice('Email verified! Redirecting…');
      setTimeout(() => router.push(nextUrl), 700);
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ sent: boolean; devOnlyVerificationCode?: string }>(
        '/api/v1/auth/verify-email/resend',
        { method: 'POST' }
      );
      playSound('toggle');
      setCooldown(30);
      setNotice(
        res.devOnlyVerificationCode
          ? `Verification code issued (dev code: ${res.devOnlyVerificationCode}).`
          : 'A fresh 6-digit verification code was sent to your email.'
      );
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to resend code');
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text-primary)] relative flex items-center justify-center p-6 overflow-x-clip">
      <SpatialAmbientBackdrop />
      <div className="w-full max-w-md space-y-6 relative z-10">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-3">
            <BugsnapLogoMark size={44} />
            <span className="text-[20px] font-semibold tracking-tight">BugSnap</span>
          </Link>
          <p className="text-xs text-[var(--text-secondary)]">
            Confirm your email address with the 6-digit verification code
          </p>
        </div>

        <div className="neo-surface p-6 sm:p-7 space-y-4">
          {error && (
            <div className="rounded-xl bg-[var(--status-error-bg)] border border-[var(--status-error)]/35 px-3.5 py-2.5 text-xs text-[var(--status-error)]">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl bg-[var(--status-success-bg)] border border-[var(--status-success)]/35 px-3.5 py-2.5 text-xs text-[var(--status-success)] font-mono">
              {notice}
            </div>
          )}

          {loading ? (
            <div className="text-xs text-[var(--text-muted)] text-center py-6">Checking session…</div>
          ) : !user ? (
            <div className="space-y-3 text-center">
              <p className="text-xs text-[var(--text-secondary)]">
                Sign in to verify your email address.
              </p>
              <Link href={`/login?next=${encodeURIComponent('/verify-email')}`} className="btn-ember w-full h-10 text-xs">
                Sign in
              </Link>
            </div>
          ) : user.emailVerified ? (
            <div className="text-center space-y-3 py-3">
              <div className="w-11 h-11 rounded-full bg-[var(--status-success-bg)] text-[var(--status-success)] mx-auto flex items-center justify-center">
                <IconCheck size={20} />
              </div>
              <div className="text-sm font-medium">{user.email} is verified</div>
              <Link href={nextUrl} className="btn-ember w-full h-10 text-xs">
                Continue to workspace
              </Link>
            </div>
          ) : (
            <form onSubmit={handleVerify} className="space-y-4">
              <div className="neo-inset p-3.5 rounded-xl flex items-center gap-2.5 text-xs text-[var(--text-secondary)]">
                <IconShield size={16} className="text-[var(--accent-primary)] shrink-0" />
                <span>
                  Sent to <strong className="text-[var(--text-primary)]">{user.email}</strong> (expires in 15 min)
                </span>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="verify-code" className="text-xs font-medium text-[var(--text-secondary)]">
                  6-digit verification code
                </label>
                <input
                  id="verify-code"
                  type="text"
                  inputMode="numeric"
                  autoFocus
                  required
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="neo-input font-mono text-center text-lg tracking-[0.35em]"
                />
              </div>

              <button type="submit" disabled={busy || code.length !== 6} className="neo-btn-primary w-full">
                {busy ? 'Verifying…' : 'Verify email'}
              </button>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-xs">
                <button
                  type="button"
                  disabled={cooldown > 0}
                  onClick={() => void handleResend()}
                  className="text-[var(--accent-primary)] hover:underline disabled:opacity-50"
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
                </button>
                <Link href={nextUrl} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                  Skip for now
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--bg)]" />}>
      <VerifyEmailInner />
    </Suspense>
  );
}
