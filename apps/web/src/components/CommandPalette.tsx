'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuth } from './AuthProvider';
import { usePreferences } from './PreferencesProvider';
import { playSound } from '@/lib/sound';

const NAV_COMMANDS = [
  { key: 'D', label: 'Overview', href: '/dashboard', hint: 'G D' },
  { key: 'R', label: 'Recordings', href: '/recordings', hint: 'G R' },
  { key: 'B', label: 'Bug reports', href: '/bugs', hint: 'G B' },
  { key: 'P', label: 'Projects', href: '/projects', hint: 'G P' },
  { key: 'T', label: 'Team & audit', href: '/team', hint: 'G T' },
  { key: 'L', label: 'SDK lab', href: '/sdk-lab', hint: 'G L' },
  { key: 'S', label: 'Settings', href: '/settings', hint: 'G S' },
  { key: 'O', label: 'Documentation', href: '/docs', hint: 'G O' },
];

const EASE = [0.22, 1, 0.36, 1] as const;

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

export function CommandPalette() {
  const router = useRouter();
  const { user } = useAuth();
  const { shortcutsEnabled, soundEnabled, themePreference, setSoundEnabled, setThemePreference } = usePreferences();

  const [open, setOpen] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!shortcutsEnabled) return;
    let chordPending = false;
    let chordTimer: ReturnType<typeof setTimeout> | null = null;

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        playSound('open');
        setOpen((v) => !v);
        setShowHelp(false);
        return;
      }
      if (e.key === 'Escape') {
        setOpen(false);
        setShowHelp(false);
        return;
      }
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') {
        e.preventDefault();
        playSound('open');
        setShowHelp((v) => !v);
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'g' && !chordPending) {
        chordPending = true;
        if (chordTimer) clearTimeout(chordTimer);
        chordTimer = setTimeout(() => { chordPending = false; }, 1200);
        return;
      }
      if (chordPending && user) {
        chordPending = false;
        if (chordTimer) clearTimeout(chordTimer);
        const match = NAV_COMMANDS.find((c) => c.key.toLowerCase() === lower);
        if (match) {
          e.preventDefault();
          playSound('click');
          router.push(match.href);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (chordTimer) clearTimeout(chordTimer);
    };
  }, [shortcutsEnabled, router, user]);

  const actions = [
    ...NAV_COMMANDS.map((c) => ({
      id: c.href,
      label: c.label,
      hint: c.hint,
      run: () => { playSound('click'); router.push(c.href); },
    })),
    {
      id: 'theme-system',
      label: 'Theme: Follow system (default)',
      hint: themePreference === 'system' ? 'Active' : '',
      run: () => setThemePreference('system'),
    },
    {
      id: 'theme-light',
      label: 'Theme: Paper & graphite',
      hint: themePreference === 'spatial-light' ? 'Active' : '',
      run: () => setThemePreference('spatial-light'),
    },
    {
      id: 'theme-dark',
      label: 'Theme: Dark graphite',
      hint: themePreference === 'spatial-dark' ? 'Active' : '',
      run: () => setThemePreference('spatial-dark'),
    },
    {
      id: 'toggle-sound',
      label: soundEnabled ? 'Mute sound effects' : 'Enable sound effects',
      hint: soundEnabled ? 'On' : 'Off',
      run: () => setSoundEnabled(!soundEnabled),
    },
  ].filter((a) => a.label.toLowerCase().includes(query.toLowerCase()));

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14, ease: EASE }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-50 bg-black/35 flex items-start justify-center pt-[14vh] px-4"
          >
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.18, ease: EASE }}
              onClick={(e) => e.stopPropagation()}
              className="neo-surface w-full max-w-lg p-3 space-y-2 shadow-[var(--shadow-float)]"
            >
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to page or switch theme"
                className="neo-input"
              />
              <div className="max-h-72 overflow-y-auto space-y-0.5 py-1">
                {actions.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => { a.run(); setOpen(false); setQuery(''); }}
                    className="w-full h-9 text-left px-3 rounded-[8px] flex items-center justify-between text-[13px] hover:bg-[var(--surface-inset)] transition-colors"
                  >
                    <span className="text-[var(--text-primary)]">{a.label}</span>
                    {a.hint && <span className="keycap">{a.hint}</span>}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between pt-2 px-1 border-t border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)]">
                <span>Press Esc to close or ? for all shortcuts</span>
                <span className="keycap">⌘K</span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showHelp && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowHelp(false)}
            className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center px-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.18, ease: EASE }}
              onClick={(e) => e.stopPropagation()}
              className="neo-surface w-full max-w-md p-6 space-y-4 shadow-[var(--shadow-float)]"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-medium">Keyboard shortcuts</h3>
                <button type="button" onClick={() => setShowHelp(false)} className="text-[13px] text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                  Close
                </button>
              </div>
              <div className="space-y-1.5 text-[13px]">
                {[
                  ['⌘K', 'Command palette'],
                  ['?', 'Shortcut reference'],
                  ...NAV_COMMANDS.map((c) => [`G ${c.key}`, c.label]),
                  ['Esc', 'Dismiss modal'],
                ].map(([k, desc]) => (
                  <div key={k} className="h-9 px-3 rounded-[8px] bg-[var(--surface-inset)] flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">{desc}</span>
                    <span className="keycap">{k}</span>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
