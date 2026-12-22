'use client';

import React from 'react';
import { API_BASE } from '@/lib/api';
import { playSound } from '@/lib/sound';

export function GoogleAuthButton({ nextUrl }: { nextUrl: string }) {
  return (
    <a
      href={`${API_BASE}/api/v1/auth/google/start?next=${encodeURIComponent(nextUrl)}`}
      onClick={() => playSound('click')}
      className="group relative block w-full rounded-[12px] p-[1.5px] transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.985]"
      style={{
        background:
          'linear-gradient(110deg, #4285F4 0%, #34A853 34%, #FBBC05 68%, #EA4335 100%)',
        boxShadow: '0 8px 24px -10px rgba(66, 133, 244, 0.55), 0 4px 14px -6px rgba(234, 67, 53, 0.35)',
      }}
    >
      <span className="flex w-full items-center justify-center gap-2.5 rounded-[10.5px] bg-[var(--surface-solid)] group-hover:bg-[var(--surface-elevated)] px-4 py-2.5 text-[13px] font-medium text-[var(--text-primary)] transition-colors">
        <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shadow-sm shrink-0">
          <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.82-.07-1.6-.21-2.36H12v4.47h6.44a5.51 5.51 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.57-5.15 3.57-8.73z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.1A12 12 0 0 0 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.27a12 12 0 0 0 0 10.78l4-3.1z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.76 0 3.34.6 4.58 1.8l3.44-3.44C17.95 1.18 15.24 0 12 0A12 12 0 0 0 1.27 6.61l4 3.1C6.22 6.86 8.87 4.75 12 4.75z"
            />
          </svg>
        </span>
        <span>Continue with Google</span>
      </span>
    </a>
  );
}
