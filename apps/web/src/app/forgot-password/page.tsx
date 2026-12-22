'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { BugsnapLogoMark } from '@/components/icons';
import { usePreferences } from '@/components/PreferencesProvider';
import { RecaptchaWidget } from '@/components/RecaptchaWidget';
import { SpatialAmbientBackdrop } from '@/components/SpatialMotion';
import { apiRequest } from '@/lib/api';
import { playSound } from '@/lib/sound';

export default function ForgotPasswordPage() {
  const { isDarkTheme } = usePreferences();
  const [email, setEmail] = useState('');
  const [recaptchaToken, setRecaptchaToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [devToken, setDevToken] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setDevToken('');
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string; devOnlyResetToken?: string }>(
        '/api/v1/auth/password-reset/request',
        {
          method: 'POST',
          skipAuthRefresh: true,
          body: JSON.stringify({
            email,
            ...(recaptchaToken ? { recaptchaToken } : {}),
          }),
        }
      );
      playSound('success');
      setMessage(res.message);
      if (res.devOnlyResetToken) setDevToken(res.devOnlyResetToken);
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to request password recovery');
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
          <p className="text-xs text-[var(--text-secondary)]">
            Recover access to your BugSnap workspace
          </p>
        </div>

        <form onSubmit={handleSubmit} className="neo-surface p-6 sm:p-7 space-y-4">
          {error && (
            <div className="rounded-xl bg-[var(--status-error-bg)] border border-[var(--status-error)]/35 px-3.5 py-2.5 text-xs text-[var(--status-error)]">
              {error}
            </div>
          )}
          {message && (
            <div className="rounded-xl bg-[var(--status-success-bg)] border border-[var(--status-success)]/35 px-3.5 py-3 text-xs text-[var(--status-success)] space-y-2">
              <div>{message}</div>
              {devToken && (
                <Link
                  href={`/reset-password?token=${encodeURIComponent(devToken)}`}
                  className="inline-block font-mono underline text-[var(--accent-primary)]"
                >
                  Open dev reset link
                </Link>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="reset-email" className="text-xs font-medium text-[var(--text-secondary)]">
              Account email
            </label>
            <input
              id="reset-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.dev"
              className="neo-input"
            />
          </div>

          <RecaptchaWidget
            onToken={setRecaptchaToken}
            theme={isDarkTheme ? 'dark' : 'light'}
          />

          <button type="submit" disabled={busy} className="neo-btn-primary w-full">
            {busy ? 'Sending recovery link…' : 'Send recovery link'}
          </button>

          <p className="text-[11px] text-center text-[var(--text-secondary)] pt-1">
            Remembered your password?{' '}
            <Link href="/login" className="text-[var(--accent-primary)] hover:underline">
              Back to sign in
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
