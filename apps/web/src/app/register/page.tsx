'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { AuthOrg, AuthUser, useAuth } from '@/components/AuthProvider';
import { usePreferences } from '@/components/PreferencesProvider';
import { RecaptchaWidget } from '@/components/RecaptchaWidget';
import { BugsnapLogoMark } from '@/components/icons';
import { GoogleAuthButton } from '@/components/GoogleAuthButton';
import { SpatialAmbientBackdrop } from '@/components/SpatialMotion';
import { playSound } from '@/lib/sound';

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return '/dashboard';
  }
  return raw;
}

function RegisterInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = safeNextPath(searchParams.get('next'));
  const { setSession } = useAuth();
  const { isDarkTheme } = usePreferences();

  const [name, setName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recaptchaToken, setRecaptchaToken] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await apiRequest<{
        accessToken: string;
        user: AuthUser;
        organizations: AuthOrg[];
      }>('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          ...(organizationName.trim() ? { organizationName: organizationName.trim() } : {}),
          ...(recaptchaToken ? { recaptchaToken } : {}),
        }),
        skipAuthRefresh: true,
      });
      playSound('success');
      setSession(data);
      router.replace(`/verify-email?next=${encodeURIComponent(nextUrl)}`);
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to register account');
    } finally {
      setSubmitting(false);
    }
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
          <p className="text-xs text-[var(--text-secondary)]">Create your isolated organization workspace</p>
        </div>

        <form onSubmit={handleSubmit} className="neo-surface p-6 sm:p-7 space-y-4">
          {error && (
            <div className="rounded-xl bg-[#FB7185]/12 border border-[#FB7185]/35 px-3.5 py-2.5 text-xs text-[#FB7185]">
              {error}
            </div>
          )}

          <GoogleAuthButton nextUrl={nextUrl} />

          <div className="space-y-1.5">
            <label htmlFor="name" className="text-xs font-medium text-[var(--text-secondary)]">Full name</label>
            <input id="name" type="text" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Maya Chen" className="neo-input" />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="org" className="text-xs font-medium text-[var(--text-secondary)]">Organization name</label>
            <input id="org" type="text" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} placeholder="Acme Engineering" className="neo-input" />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="email" className="text-xs font-medium text-[var(--text-secondary)]">Work email</label>
            <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.dev" className="neo-input" />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="text-xs font-medium text-[var(--text-secondary)]">
              Password (10+ chars, upper, lower, number)
            </label>
            <input id="password" type="password" required minLength={10} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" className="neo-input" />
          </div>

          <RecaptchaWidget
            onToken={setRecaptchaToken}
            theme={isDarkTheme ? 'dark' : 'light'}
          />

          <button type="submit" disabled={submitting} className="neo-btn-primary w-full mt-2">
            {submitting ? 'Creating workspace…' : 'Create account'}
          </button>

          <p className="text-[11px] text-center text-[var(--text-secondary)] pt-1">
            By registering you agree to our{' '}
            <Link href="/legal/terms" className="text-[var(--accent-primary)] hover:underline">Terms</Link> &amp;{' '}
            <Link href="/legal/privacy" className="text-[var(--accent-primary)] hover:underline">Privacy Policy</Link>.
          </p>
          <p className="text-[11px] text-center text-[var(--text-secondary)]">
            Already have an account?{' '}
            <Link
              href={`/login${nextUrl !== '/dashboard' ? `?next=${encodeURIComponent(nextUrl)}` : ''}`}
              className="text-[var(--accent-primary)] hover:underline"
            >
              Sign in
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg)]" />}>
      <RegisterInner />
    </Suspense>
  );
}
