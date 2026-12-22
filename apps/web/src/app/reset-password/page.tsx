'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { BugsnapLogoMark, IconCheck } from '@/components/icons';
import { SpatialAmbientBackdrop } from '@/components/SpatialMotion';
import { apiRequest } from '@/lib/api';
import { playSound } from '@/lib/sound';

function ResetPasswordInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get('token') ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      playSound('error');
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/v1/auth/password-reset/confirm', {
        method: 'POST',
        skipAuthRefresh: true,
        body: JSON.stringify({ token: token.trim(), newPassword }),
      });
      playSound('success');
      setDone(true);
      setTimeout(() => router.push('/login'), 1200);
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to reset password');
    } finally {
      setBusy(false);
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
          <p className="text-xs text-[var(--text-secondary)]">Choose a new password for your account</p>
        </div>

        <div className="neo-surface p-6 sm:p-7 space-y-4">
          {error && (
            <div className="rounded-xl bg-[var(--status-error-bg)] border border-[var(--status-error)]/35 px-3.5 py-2.5 text-xs text-[var(--status-error)]">
              {error}
            </div>
          )}

          {done ? (
            <div className="text-center space-y-3 py-4">
              <div className="w-11 h-11 rounded-full bg-[var(--status-success-bg)] text-[var(--status-success)] mx-auto flex items-center justify-center">
                <IconCheck size={20} />
              </div>
              <div className="text-sm font-medium">Password updated</div>
              <p className="text-xs text-[var(--text-secondary)]">
                Existing sessions were revoked for security. Redirecting to sign in…
              </p>
              <Link href="/login" className="btn-ember w-full h-10 text-xs">
                Sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {!searchParams.get('token') && (
                <div className="space-y-1.5">
                  <label htmlFor="reset-token" className="text-xs font-medium text-[var(--text-secondary)]">
                    Recovery token
                  </label>
                  <input
                    id="reset-token"
                    required
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Paste recovery token from email"
                    className="neo-input font-mono text-xs"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="new-pwd" className="text-xs font-medium text-[var(--text-secondary)]">
                  New password (10+ chars, upper, lower, number)
                </label>
                <input
                  id="new-pwd"
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••••"
                  className="neo-input"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="confirm-pwd" className="text-xs font-medium text-[var(--text-secondary)]">
                  Confirm new password
                </label>
                <input
                  id="confirm-pwd"
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••••"
                  className="neo-input"
                />
              </div>

              <button type="submit" disabled={busy} className="neo-btn-primary w-full">
                {busy ? 'Updating password…' : 'Reset password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--bg)]" />}>
      <ResetPasswordInner />
    </Suspense>
  );
}
