'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { API_BASE, ApiClientError, apiRequest } from '@/lib/api';
import { AuthOrg, AuthUser, useAuth } from '@/components/AuthProvider';
import { usePreferences } from '@/components/PreferencesProvider';
import { RecaptchaWidget } from '@/components/RecaptchaWidget';
import { BugsnapLogoMark, IconShield } from '@/components/icons';
import { SpatialAmbientBackdrop } from '@/components/SpatialMotion';
import { playSound } from '@/lib/sound';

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
  const { resolvedTheme } = usePreferences();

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
          <a
            href={`${API_BASE}/api/v1/auth/google/start?next=${encodeURIComponent(nextUrl)}`}
            onClick={() => playSound('click')}
            className="neo-btn-secondary w-full text-xs py-2.5"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.49 12.27c0-.82-.07-1.6-.21-2.36H12v4.47h6.44a5.51 5.51 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.57-5.15 3.57-8.73z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.1A12 12 0 0 0 12 24z" />
              <path fill="#FBBC05" d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.27a12 12 0 0 0 0 10.78l4-3.1z" />
              <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.6 4.58 1.8l3.44-3.44C17.95 1.18 15.24 0 12 0A12 12 0 0 0 1.27 6.61l4 3.1C6.22 6.86 8.87 4.75 12 4.75z" />
            </svg>
            Continue with Google
          </a>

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
            <label htmlFor="password" className="text-xs font-medium text-[var(--text-secondary)]">Password</label>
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
            <div className="space-y-1.5">
              <label htmlFor="totp" className="text-xs font-medium text-[var(--accent-primary)]">
                Two-Factor Code (TOTP)
              </label>
              <input
                id="totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                className="neo-input font-mono tracking-widest"
              />
            </div>
          )}

          <RecaptchaWidget
            onToken={setRecaptchaToken}
            theme={resolvedTheme === 'spatial-dark' ? 'dark' : 'light'}
          />

          <button type="submit" disabled={submitting} className="neo-btn-primary w-full mt-2">
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>

          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
            <button type="button" onClick={fillDemo} className="neo-btn-secondary w-full text-xs">
              <IconShield size={14} className="text-[#FBBF24]" />
              Fill DEMO credentials (demo@bugsnap.dev)
            </button>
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
