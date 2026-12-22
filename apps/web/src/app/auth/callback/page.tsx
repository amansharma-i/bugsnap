'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthOrg, AuthUser, useAuth } from '@/components/AuthProvider';
import { BugsnapLogoMark } from '@/components/icons';
import { SpatialAmbientBackdrop } from '@/components/SpatialMotion';
import { apiRequest } from '@/lib/api';
import { playSound } from '@/lib/sound';

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return '/dashboard';
  }
  return raw;
}

function CallbackInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setSession } = useAuth();
  const [error, setError] = useState('');

  useEffect(() => {
    const code = searchParams.get('code');
    const nextUrl = safeNextPath(searchParams.get('next'));
    if (!code) {
      setError('Missing Google sign-in exchange code.');
      return;
    }

    let cancelled = false;
    apiRequest<{ accessToken: string; user: AuthUser; organizations: AuthOrg[] }>(
      '/api/v1/auth/google/exchange',
      {
        method: 'POST',
        skipAuthRefresh: true,
        body: JSON.stringify({ code }),
      }
    )
      .then((data) => {
        if (cancelled) return;
        playSound('success');
        setSession(data);
        router.replace(nextUrl);
      })
      .catch((err) => {
        if (cancelled) return;
        playSound('error');
        setError(err instanceof Error ? err.message : 'Unable to complete Google sign-in');
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, setSession, router]);

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text-primary)] relative flex items-center justify-center p-6 overflow-x-clip">
      <SpatialAmbientBackdrop />
      <div className="w-full max-w-sm neo-surface p-6 text-center space-y-4 relative z-10">
        <div className="flex justify-center">
          <BugsnapLogoMark size={40} />
        </div>
        {error ? (
          <>
            <div className="text-sm font-medium text-[var(--status-error)]">{error}</div>
            <Link href="/login" className="btn-ember w-full h-10 text-xs">
              Back to sign in
            </Link>
          </>
        ) : (
          <>
            <div className="text-sm font-medium">Completing Google sign-in…</div>
            <p className="text-xs text-[var(--text-muted)]">Securing your workspace session</p>
          </>
        )}
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--bg)]" />}>
      <CallbackInner />
    </Suspense>
  );
}
