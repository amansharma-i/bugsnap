'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ThemePreference } from '@bugsnap/shared';
import { useAuth } from './AuthProvider';
import { apiRequest } from '@/lib/api';
import { playSound, setSoundEnabled as setAudioEngineEnabled } from '@/lib/sound';

export type ResolvedTheme = 'spatial-light' | 'spatial-dark' | 'linear-obsidian' | 'cyber-amber';

export const THEME_META: Record<
  ResolvedTheme,
  { label: string; shortLabel: string; bg: string; isDark: boolean }
> = {
  'spatial-light': { label: 'Paper Studio', shortLabel: 'Light', bg: '#ECEEF2', isDark: false },
  'spatial-dark': { label: 'Ember Graphite', shortLabel: 'Ember', bg: '#0C0E12', isDark: true },
  'linear-obsidian': { label: 'Linear Obsidian', shortLabel: 'Obsidian', bg: '#010102', isDark: true },
  'cyber-amber': { label: 'Cyber Amber', shortLabel: 'Amber', bg: '#090B0E', isDark: true },
};

interface PrefsContextValue {
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  isDarkTheme: boolean;
  soundEnabled: boolean;
  shortcutsEnabled: boolean;
  setThemePreference: (theme: ThemePreference, persist?: boolean) => void;
  cycleTheme: () => void;
  setSoundEnabled: (val: boolean, persist?: boolean) => void;
  setShortcutsEnabled: (val: boolean, persist?: boolean) => void;
}

const PrefsContext = createContext<PrefsContextValue | null>(null);

function normalizeThemePref(raw: string | null | undefined): ResolvedTheme | 'system' {
  if (raw === 'spatial-dark' || raw === 'dark-neo' || raw === 'midnight') return 'spatial-dark';
  if (raw === 'spatial-light' || raw === 'light-neo') return 'spatial-light';
  if (raw === 'linear-obsidian') return 'linear-obsidian';
  if (raw === 'cyber-amber') return 'cyber-amber';
  return 'system';
}

function resolveSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined') return 'spatial-dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'spatial-dark' : 'spatial-light';
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const { user, refreshMe } = useAuth();
  const [themePreference, setThemeState] = useState<ThemePreference>('system');
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>('spatial-dark');
  const [soundEnabled, setSoundState] = useState(true);
  const [shortcutsEnabled, setShortcutsState] = useState(true);

  useEffect(() => {
    const savedTheme = localStorage.getItem('bugsnap_theme_v3');
    if (savedTheme) {
      setThemeState(normalizeThemePref(savedTheme));
    }
    const savedSound = localStorage.getItem('bugsnap_sound');
    if (savedSound !== null) {
      const enabled = savedSound === 'true';
      setSoundState(enabled);
      setAudioEngineEnabled(enabled);
    }
    const savedShort = localStorage.getItem('bugsnap_shortcuts');
    if (savedShort !== null) setShortcutsState(savedShort === 'true');
  }, []);

  useEffect(() => {
    if (!user) return;
    const savedLocal = localStorage.getItem('bugsnap_theme_v3');
    if (!savedLocal && user.themePreference) {
      setThemeState(normalizeThemePref(user.themePreference));
    }
    if (typeof user.soundEnabled === 'boolean') {
      setSoundState(user.soundEnabled);
      setAudioEngineEnabled(user.soundEnabled);
    }
    if (typeof user.shortcutsEnabled === 'boolean') {
      setShortcutsState(user.shortcutsEnabled);
    }
  }, [user]);

  useEffect(() => {
    const apply = () => {
      const norm = normalizeThemePref(themePreference);
      const target: ResolvedTheme = norm === 'system' ? resolveSystemTheme() : norm;
      const meta = THEME_META[target];
      setResolvedTheme(target);
      const root = document.documentElement;
      root.setAttribute('data-theme', target);
      root.style.colorScheme = meta.isDark ? 'dark' : 'light';
      root.style.backgroundColor = meta.bg;
    };
    apply();
    if (themePreference !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [themePreference]);

  const setThemePreference = useCallback(
    (next: ThemePreference, persist = true) => {
      const norm = normalizeThemePref(next);
      setThemeState(norm);
      localStorage.setItem('bugsnap_theme_v3', norm);
      playSound('theme');
      if (persist && user) {
        void apiRequest('/api/v1/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify({ themePreference: norm }),
        }).then(() => refreshMe()).catch(() => {});
      }
    },
    [user, refreshMe]
  );

  const cycleTheme = useCallback(() => {
    const order: Array<ThemePreference> = ['system', 'spatial-light', 'spatial-dark', 'linear-obsidian', 'cyber-amber'];
    const idx = order.indexOf(normalizeThemePref(themePreference));
    const next = order[(idx + 1) % order.length] ?? 'system';
    setThemePreference(next);
  }, [themePreference, setThemePreference]);

  const setSoundEnabled = useCallback(
    (val: boolean, persist = true) => {
      setSoundState(val);
      setAudioEngineEnabled(val);
      localStorage.setItem('bugsnap_sound', String(val));
      if (val) playSound('toggle');
      if (persist && user) {
        void apiRequest('/api/v1/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify({ soundEnabled: val }),
        }).then(() => refreshMe()).catch(() => {});
      }
    },
    [user, refreshMe]
  );

  const setShortcutsEnabled = useCallback(
    (val: boolean, persist = true) => {
      setShortcutsState(val);
      localStorage.setItem('bugsnap_shortcuts', String(val));
      playSound('toggle');
      if (persist && user) {
        void apiRequest('/api/v1/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify({ shortcutsEnabled: val }),
        }).then(() => refreshMe()).catch(() => {});
      }
    },
    [user, refreshMe]
  );

  return (
    <PrefsContext.Provider
      value={{
        themePreference,
        resolvedTheme,
        isDarkTheme: THEME_META[resolvedTheme].isDark,
        soundEnabled,
        shortcutsEnabled,
        setThemePreference,
        cycleTheme,
        setSoundEnabled,
        setShortcutsEnabled,
      }}
    >
      {children}
    </PrefsContext.Provider>
  );
}

export function usePreferences(): PrefsContextValue {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error('usePreferences must be used inside PreferencesProvider');
  return ctx;
}
