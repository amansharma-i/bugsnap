'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { playSound } from '@/lib/sound';

const CONSENT_KEY = 'bugsnap_cookie_consent_v1';

export function CookieConsent() {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [preferences, setPreferences] = useState(true);
  const [analytics, setAnalytics] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(CONSENT_KEY)) setVisible(true);
    } catch {
      setVisible(true);
    }
    const onOpen = () => { setVisible(true); setExpanded(true); };
    window.addEventListener('bugsnap:open-cookie-prefs', onOpen);
    return () => window.removeEventListener('bugsnap:open-cookie-prefs', onOpen);
  }, []);

  function commit(prefVal: boolean, analyticsVal: boolean) {
    try {
      localStorage.setItem(
        CONSENT_KEY,
        JSON.stringify({ essential: true, preferences: prefVal, analytics: analyticsVal, updatedAt: new Date().toISOString() })
      );
      document.cookie = `bugsnap_cookie_consent=${encodeURIComponent(JSON.stringify({ p: prefVal, a: analyticsVal }))}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // ignore storage errors
    }
    playSound('success');
    setVisible(false);
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          role="dialog"
          aria-label="Cookie preferences"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-[360px] z-50 neo-surface p-5 space-y-3 shadow-[var(--shadow-float)]"
        >
          <div className="text-[14px] font-medium">Cookie preferences</div>
          <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
            Essential cookies keep sign-in sessions secure. Optional storage remembers theme and sound settings. See{' '}
            <Link href="/legal/cookies" className="text-[var(--accent-primary)] hover:underline">
              cookie policy
            </Link>
            .
          </p>

          {expanded && (
            <div className="space-y-1.5 text-[13px]">
              <div className="h-9 px-3 rounded-[8px] bg-[var(--surface-inset)] flex items-center justify-between">
                <span>Essential auth</span>
                <span className="font-mono text-[12px] text-[var(--status-success)]">Always on</span>
              </div>
              <label className="h-9 px-3 rounded-[8px] bg-[var(--surface-inset)] flex items-center justify-between cursor-pointer">
                <span>Preferences</span>
                <input type="checkbox" checked={preferences} onChange={(e) => setPreferences(e.target.checked)} className="accent-[var(--accent-primary)]" />
              </label>
              <label className="h-9 px-3 rounded-[8px] bg-[var(--surface-inset)] flex items-center justify-between cursor-pointer">
                <span>Analytics</span>
                <input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} className="accent-[var(--accent-primary)]" />
              </label>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button type="button" onClick={() => commit(true, true)} className="neo-btn-primary text-[13px] flex-1">
              Accept all
            </button>
            <button type="button" onClick={() => commit(false, false)} className="neo-btn-secondary text-[13px]">
              Essential
            </button>
            <button
              type="button"
              onClick={() => (expanded ? commit(preferences, analytics) : setExpanded(true))}
              className="text-[13px] text-[var(--text-muted)] hover:text-[var(--text-primary)] px-2"
            >
              {expanded ? 'Save' : 'Options'}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
