'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { useAuth } from './AuthProvider';
import { BugsnapLogoMark, IconArrowRight, IconCheck, IconCopy } from './icons';
import { SPATIAL_EASE, SpatialAmbientBackdrop } from './SpatialMotion';
import { playSound } from '@/lib/sound';

export const DOCS_NAV = [
  {
    group: 'Start',
    items: [
      { href: '/docs', label: 'Overview & Downloads' },
      { href: '/docs/getting-started', label: 'Getting started' },
    ],
  },
  {
    group: 'Capture',
    items: [
      { href: '/docs/sdk', label: 'Recording SDK' },
      { href: '/docs/extension', label: 'Browser extension (MV3)' },
      { href: '/docs/api-keys', label: 'API keys & scopes' },
    ],
  },
  {
    group: 'Platform',
    items: [
      { href: '/docs/api-reference', label: 'REST & WebSocket API' },
      { href: '/docs/privacy-security', label: 'Privacy & security' },
      { href: '/docs/self-hosting', label: 'Self-hosting & Docker' },
      { href: '/docs/mastering', label: 'Mastering BugSnap' },
    ],
  },
];

export function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      playSound('success');
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  return (
    <div className="spatial-monitor overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.08] text-[11px] font-mono text-[#9BA3B0]">
        <span>{label || 'code'}</span>
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
        >
          {copied ? <IconCheck size={12} className="text-[#4CC38A]" /> : <IconCopy size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-4 text-[12px] leading-relaxed font-mono text-[#E5E7EB] overflow-x-auto">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function DocsShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const flat = DOCS_NAV.flatMap((g) => g.items);
  const idx = flat.findIndex((i) => i.href === pathname);
  const prev = idx > 0 ? flat[idx - 1] : null;
  const next = idx >= 0 && idx < flat.length - 1 ? flat[idx + 1] : null;

  const NavContent = (
    <div className="space-y-6">
      {DOCS_NAV.map((section) => (
        <div key={section.group}>
          <div className="text-[12px] text-[var(--text-muted)] px-2.5 mb-2">{section.group}</div>
          <div className="space-y-0.5">
            {section.items.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => {
                    playSound('click');
                    setMobileOpen(false);
                  }}
                  className={`block h-9 leading-9 px-2.5 rounded-[8px] text-[13px] transition-colors truncate ${
                    active
                      ? 'bg-[var(--surface-solid)] text-[var(--accent-primary)] font-medium border border-[var(--border-subtle)] shadow-[var(--shadow-raised)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-inset)]/60'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text-primary)] relative">
      <SpatialAmbientBackdrop />
      <header className="sticky top-0 z-30 spatial-glass-bar border-b border-[var(--border-subtle)]">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle docs menu"
              className="lg:hidden neo-raised w-9 h-9 flex items-center justify-center"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
            <div className="flex items-center gap-2">
              <Link href={user ? '/dashboard' : '/'} className="flex items-center gap-2.5">
                <BugsnapLogoMark size={36} />
                <span className="text-[17px] font-semibold tracking-tight">BugSnap</span>
              </Link>
              <Link href="/docs" className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] font-mono">
                / docs
              </Link>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            {user ? (
              <>
                <Link href="/projects" className="hidden sm:inline-flex neo-btn-secondary h-9 px-3 text-[13px]">
                  API keys
                </Link>
                <Link href="/dashboard" className="btn-ember h-9 px-3.5 text-[13px]">
                  Dashboard <IconArrowRight size={13} />
                </Link>
              </>
            ) : (
              <>
                <Link href="/login?next=/docs" className="hidden sm:inline-flex neo-btn-secondary h-9 px-3 text-[13px]">
                  Sign in
                </Link>
                <Link href="/register" className="btn-ember h-9 px-3.5 text-[13px]">
                  Start free <IconArrowRight size={13} />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-[1380px] mx-auto px-4 sm:px-6 py-8 lg:py-10 grid lg:grid-cols-12 gap-8 items-start">
        <aside className="hidden lg:block lg:col-span-3 sticky top-24">
          {NavContent}
        </aside>

        {mobileOpen && (
          <div className="lg:hidden col-span-full neo-surface p-4">
            {NavContent}
          </div>
        )}

        <motion.article
          key={pathname}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: SPATIAL_EASE }}
          className="lg:col-span-9 min-w-0 space-y-8"
        >
          <div className="space-y-2 pb-6 border-b border-[var(--border-subtle)]">
            <h1 className="text-[30px] sm:text-[36px] font-medium tracking-[-0.025em] leading-[1.12]">
              {title}
            </h1>
            <p className="text-[15px] sm:text-[16px] text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              {description}
            </p>
          </div>

          {children}

          <div className="pt-8 border-t border-[var(--border-subtle)] flex items-center justify-between gap-4 text-[13px]">
            {prev ? (
              <Link href={prev.href} className="neo-btn-secondary h-10 px-4">
                ← {prev.label}
              </Link>
            ) : <span />}
            {next && (
              <Link href={next.href} className="neo-btn-primary h-10 px-4">
                {next.label} →
              </Link>
            )}
          </div>
        </motion.article>
      </div>
    </div>
  );
}
