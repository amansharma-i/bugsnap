'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ApiClientError, apiRequest } from '@/lib/api';
import { AuthOrg, AuthUser, useAuth } from '@/components/AuthProvider';
import { usePreferences } from '@/components/PreferencesProvider';
import { RecaptchaWidget } from '@/components/RecaptchaWidget';
import { BugsnapLogoMark, IconShield } from '@/components/icons';
import { GoogleAuthButton } from '@/components/GoogleAuthButton';
import { SpatialAmbientBackdrop } from '@/components/SpatialMotion';
import { playSound } from '@/lib/sound';

const SHOW_DEMO =
  process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_ENABLE_DEMO === 'true';

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return '/dashboard';
  }
  return raw;
}

function LoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setSession } = useAuth();
  const { isDarkTheme } = usePreferences();

  const nextUrl = safeNextPath(searchParams.get('next'));
  const oauthError = searchParams.get('error');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recaptchaToken, setRecaptchaToken] = useState('');
  const [mfaNeeded, setMfaNeeded] = useState(false);
  const [error, setError] = useState(oauthError || '');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const payload: Record<string, string> = { email, password };
      if (mfaNeeded && totpCode) payload.totpCode = totpCode;
      if (recaptchaToken) payload.recaptchaToken = recaptchaToken;
      const data = await apiRequest<{
        accessToken: string;
        user: AuthUser;
        organizations: AuthOrg[];
      }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
        skipAuthRefresh: true,
      });
      playSound('success');
      setSession(data);
      router.replace(nextUrl);
    } catch (err) {
      playSound('error');
      if (err instanceof ApiClientError && err.code === 'MFA_REQUIRED') {
        setMfaNeeded(true);
        setError('Enter the 6-digit code from your authenticator app.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo() {
    playSound('click');
    setEmail('demo@bugsnap.dev');
    setPassword('BugSnapDemo123!');
    setError('');
  }

  return (
    <div className="min-h-dvh bg-[var(--bg)] flex items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      <SpatialAmbientBackdrop />
      <div className="w-full max-w-md space-y-6 relative z-10">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-3">
            <BugsnapLogoMark size={48} />
            <span className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">BugSnap</span>
          </Link>
          <p className="text-xs text-[var(--text-secondary)]">
            {nextUrl !== '/dashboard'
              ? 'Sign in to continue to your requested page'
              : 'Sign in to your debugging & replay workspace'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="neo-surface p-6 sm:p-7 space-y-4">
          {error && (
            <div className="rounded-xl bg-[#FB7185]/12 border border-[#FB7185]/35 px-3.5 py-2.5 text-xs text-[#FB7185]">
              {error}
            </div>
          )}

          {/* Google OAuth 2.0 Consent Button */}
          <GoogleAuthButton nextUrl={nextUrl} />

          <div className="flex items-center gap-3 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            <div className="h-px flex-1 bg-[var(--border-subtle)]" />
            <span>or email</span>
            <div className="h-px flex-1 bg-[var(--border-subtle)]" />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="email" className="text-xs font-medium text-[var(--text-secondary)]">Email</label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.dev"
              className="neo-input"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="password" className="text-xs font-medium text-[var(--text-secondary)]">Password</label>
              <Link href="/forgot-password" className="text-[11px] text-[var(--accent-primary)] hover:underline">
                Forgot password?
              </Link>
            </div>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••"
              className="neo-input"
            />
          </div>

          {mfaNeeded && (
            <div className="neo-inset p-3.5 rounded-xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="totp" className="text-xs font-medium text-[var(--accent-primary)]">
                  Two-Factor Code (TOTP)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setMfaNeeded(false);
                    setTotpCode('');
                  }}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Cancel
                </button>
              </div>
              <input
                id="totp"
                type="text"
                inputMode="numeric"
                autoFocus
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                className="neo-input font-mono text-center tracking-[0.3em]"
              />
            </div>
          )}

          <RecaptchaWidget
            onToken={setRecaptchaToken}
            theme={isDarkTheme ? 'dark' : 'light'}
          />

          <button type="submit" disabled={submitting} className="neo-btn-primary w-full mt-2">
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>

          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
            {SHOW_DEMO && (
              <button type="button" onClick={fillDemo} className="neo-btn-secondary w-full text-xs">
                <IconShield size={14} className="text-[#FBBF24]" />
                Fill DEMO credentials (demo@bugsnap.dev)
              </button>
            )}
            <p className="text-[11px] text-center text-[var(--text-secondary)]">
              New to BugSnap?{' '}
              <Link
                href={`/register${nextUrl !== '/dashboard' ? `?next=${encodeURIComponent(nextUrl)}` : ''}`}
                className="text-[var(--accent-primary)] hover:underline"
              >
                Create workspace
              </Link>
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg)]" />}>
      <LoginInner />
    </Suspense>
  );
}
