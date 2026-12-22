'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuth } from './AuthProvider';
import { ResolvedTheme, THEME_META, usePreferences } from './PreferencesProvider';
import { SPATIAL_EASE, TACTILE_SPRING } from './SpatialMotion';
import { API_BASE } from '@/lib/api';
import { playSound } from '@/lib/sound';
import {
  BugsnapLogoMark,
  IconBug,
  IconCode,
  IconDashboard,
  IconLogout,
  IconProjects,
  IconPuzzle,
  IconReplay,
  IconSearch,
  IconSettings,
  IconTeam,
} from './icons';

const NAV_GROUPS = [
  {
    label: 'Inspect',
    items: [
      { href: '/dashboard', label: 'Overview', icon: IconDashboard },
      { href: '/recordings', label: 'Recordings', icon: IconReplay },
      { href: '/bugs', label: 'Bug reports', icon: IconBug },
    ],
  },
  {
    label: 'Configure',
    items: [
      { href: '/projects', label: 'Projects', icon: IconProjects },
      { href: '/sdk-lab', label: 'SDK lab', icon: IconCode },
      { href: '/team', label: 'Team & audit', icon: IconTeam },
      { href: '/docs', label: 'Docs & MV3', icon: IconPuzzle },
      { href: '/settings', label: 'Settings', icon: IconSettings },
    ],
  },
];

function ThemeQuickIcon({ resolved, pref }: { resolved: ResolvedTheme; pref: string }) {
  if (pref === 'system') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </svg>
    );
  }
  if (resolved !== 'spatial-light') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

function AppShellInner({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, activeOrg, organizations, switchOrg, logout, loading, online } = useAuth();
  const { themePreference, resolvedTheme, cycleTheme, soundEnabled, setSoundEnabled } = usePreferences();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      const qs = searchParams?.toString();
      const target = `${pathname}${qs ? `?${qs}` : ''}`;
      router.replace(`/login?next=${encodeURIComponent(target)}`);
    }
  }, [loading, user, pathname, searchParams, router]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-6">
        <div className="neo-surface px-6 py-4 flex items-center gap-3">
          <BugsnapLogoMark size={24} />
          <span className="text-sm text-[var(--text-secondary)]">
            {loading ? 'Loading workspace' : 'Redirecting to sign in'}
          </span>
        </div>
      </div>
    );
  }

  const avatarSrc = user.avatarUrl
    ? user.avatarUrl.startsWith('http')
      ? user.avatarUrl
      : `${API_BASE}${user.avatarUrl}`
    : '';

  const initials = (user.name || user.email || 'U')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const SidebarInner = (
    <>
      <div className="flex items-center justify-between px-2 mb-5">
        <Link href="/dashboard" onClick={() => playSound('click')} className="flex items-center gap-2.5">
          <BugsnapLogoMark size={38} />
          <span className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">BugSnap</span>
        </Link>
        {activeOrg?.isDemo && (
          <span className="font-mono text-[11px] text-[var(--accent-primary)] bg-[var(--accent-soft)] border border-[var(--accent-border)] px-1.5 py-0.5 rounded-[5px]">
            Demo
          </span>
        )}
      </div>

      <div className="neo-panel p-2.5 mb-6 space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-[12px] text-[var(--text-muted)]">Workspace</span>
          <Link
            href="/team?new=1"
            onClick={() => playSound('click')}
            className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
          >
            + New
          </Link>
        </div>
        <div className="flex items-center gap-2 px-1">
          {activeOrg?.logoUrl ? (
            <img
              src={activeOrg.logoUrl.startsWith('http') ? activeOrg.logoUrl : `${API_BASE}${activeOrg.logoUrl}`}
              alt={activeOrg.name}
              className="w-6 h-6 rounded-[6px] object-cover border border-[var(--border-strong)] shrink-0"
            />
          ) : (
            <div className="w-6 h-6 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent-primary)] border border-[var(--accent-border)] flex items-center justify-center text-[10px] font-semibold shrink-0">
              {(activeOrg?.name || 'W').slice(0, 2).toUpperCase()}
            </div>
          )}
          {organizations.length > 1 ? (
            <select
              aria-label="Switch workspace"
              value={activeOrg?.id ?? ''}
              onChange={(e) => {
                playSound('toggle');
                switchOrg(e.target.value);
              }}
              className="w-full bg-transparent text-[13px] font-medium text-[var(--text-primary)] py-0.5 focus:outline-none truncate"
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id} className="bg-[var(--surface-solid)] text-[var(--text-primary)]">
                  {org.name} ({org.role})
                </option>
              ))}
            </select>
          ) : (
            <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">{activeOrg?.name}</span>
              <span className="text-[12px] text-[var(--text-muted)] capitalize shrink-0">{activeOrg?.role}</span>
            </div>
          )}
        </div>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto space-y-6">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="text-[12px] text-[var(--text-muted)] px-2.5 mb-2">{group.label}</div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href || pathname.startsWith(item.href + '/');
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => playSound('click')}
                    className={`relative h-9 px-2.5 rounded-[9px] flex items-center gap-2.5 text-[14px] transition-colors ${
                      active
                        ? 'text-[var(--text-primary)] font-medium'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/55'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="spatialActiveNav"
                        transition={TACTILE_SPRING}
                        className="absolute inset-0 rounded-[9px] bg-[var(--surface-solid)] border border-[var(--border-subtle)] shadow-[0_2px_10px_-2px_rgba(17,19,24,0.12)]"
                        aria-hidden="true"
                      />
                    )}
                    {active && (
                      <motion.span
                        layoutId="spatialActiveBar"
                        transition={TACTILE_SPRING}
                        className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[var(--accent-signal)] ember-led"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 w-4 h-4 flex items-center justify-center shrink-0">
                      <Icon size={16} strokeWidth={1.5} className={active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'} />
                    </span>
                    <span className="relative z-10 truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="pt-4 mt-4 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 px-1">
        <Link href="/settings" className="flex items-center gap-2.5 min-w-0">
          {avatarSrc ? (
            <img src={avatarSrc} alt={user.name} className="w-8 h-8 rounded-full object-cover border border-[var(--border-strong)] shrink-0" />
          ) : (
            <div className="w-8 h-8 rounded-full bg-[var(--surface-charcoal)] text-[#F2F3F5] flex items-center justify-center text-[11px] font-medium shrink-0">
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">{user.name}</div>
            <div className="text-[12px] text-[var(--text-muted)] truncate">{user.email}</div>
          </div>
        </Link>
        <button
          type="button"
          title="Sign out"
          aria-label="Sign out"
          onClick={async () => {
            playSound('click');
            await logout();
            router.push('/login');
          }}
          className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-error)] hover:bg-[var(--status-error-bg)] transition-colors shrink-0"
        >
          <IconLogout size={16} strokeWidth={1.5} />
        </button>
      </div>
    </>
  );

  return (
    <div className="h-dvh overflow-hidden bg-[var(--bg)] text-[var(--text-primary)] flex">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <aside className="hidden lg:flex w-[252px] shrink-0 flex-col spatial-glass-bar border-r border-[var(--border-subtle)] px-4 py-5 h-full overflow-y-auto">
        {SidebarInner}
      </aside>

      <AnimatePresence>
        {drawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: SPATIAL_EASE }}
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm lg:hidden flex"
          >
            <motion.aside
              initial={{ x: -272 }}
              animate={{ x: 0 }}
              exit={{ x: -272 }}
              transition={{ duration: 0.24, ease: SPATIAL_EASE }}
              onClick={(e) => e.stopPropagation()}
              className="w-[268px] max-w-[84vw] h-full bg-[var(--surface-solid)] border-r border-[var(--border-strong)] px-4 py-5 flex flex-col shadow-[var(--shadow-float)]"
            >
              {SidebarInner}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {!online && (
          <div role="status" className="bg-[var(--status-warning-bg)] border-b border-[var(--border-subtle)] px-4 sm:px-6 py-2 text-[13px] text-[var(--status-warning)] shrink-0">
            Offline — changes will retry once connection returns
          </div>
        )}
        {user.emailVerified === false && (
          <div className="bg-[var(--accent-soft)] border-b border-[var(--accent-border)] px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-[12px] text-[var(--text-primary)] shrink-0">
            <span>Verify your email address ({user.email}) with the 6-digit code we sent.</span>
            <Link href="/verify-email" className="font-medium text-[var(--accent-primary)] hover:underline shrink-0">
              Verify now
            </Link>
          </div>
        )}

        <header className="h-16 shrink-0 px-4 sm:px-6 lg:px-8 border-b border-[var(--border-subtle)] spatial-glass-bar flex items-center justify-between gap-3 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => {
                playSound('open');
                setDrawerOpen(true);
              }}
              className="lg:hidden neo-raised w-10 h-10 flex items-center justify-center text-[var(--text-primary)] shrink-0"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
            <div className="min-w-0">
              <h1 className="text-[18px] sm:text-[20px] font-medium tracking-[-0.015em] text-[var(--text-primary)] truncate leading-tight">
                {title}
              </h1>
              {subtitle && (
                <p className="text-[12px] text-[var(--text-muted)] truncate hidden sm:block">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              title={soundEnabled ? 'Mute tactile UI audio' : 'Enable tactile UI audio'}
              aria-label={soundEnabled ? 'Mute tactile UI audio' : 'Enable tactile UI audio'}
              className="neo-raised w-9 h-9 inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {soundEnabled ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M22 9l-6 6M16 9l6 6" />
                </svg>
              )}
            </button>

            <button
              type="button"
              onClick={cycleTheme}
              title={`Theme: ${THEME_META[resolvedTheme].label} (click to switch)`}
              aria-label={`Switch theme, current: ${THEME_META[resolvedTheme].label}`}
              className="neo-raised h-9 px-2.5 inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ThemeQuickIcon resolved={resolvedTheme} pref={themePreference} />
              <span className="hidden xl:inline">
                {themePreference === 'system' ? `Auto · ${THEME_META[resolvedTheme].shortLabel}` : THEME_META[resolvedTheme].shortLabel}
              </span>
            </button>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))}
              className="hidden sm:inline-flex items-center gap-2 h-9 px-3 rounded-[10px] bg-[var(--surface-solid)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
            >
              <IconSearch size={14} strokeWidth={1.5} />
              <span>Search</span>
              <span className="keycap">⌘K</span>
            </button>

            {actions}
          </div>
        </header>

        <div className="flex-1 overflow-y-auto overflow-x-hidden">
          <motion.main
            id="main-content"
            key={pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: SPATIAL_EASE }}
            className="p-4 sm:p-6 lg:p-8 max-w-[1480px] w-full mx-auto pb-16"
          >
            {children}
          </motion.main>
        </div>
      </div>
    </div>
  );
}

export function AppShell(props: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg)]" />}>
      <AppShellInner {...props} />
    </Suspense>
  );
}
