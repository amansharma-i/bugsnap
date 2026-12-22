'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Role, ThemePreference } from '@bugsnap/shared';
import {
  ApiClientError,
  apiRequest,
  getActiveOrgId,
  setAccessToken,
  setActiveOrgId,
} from '@/lib/api';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  bio?: string;
  avatarUrl?: string;
  themePreference?: ThemePreference;
  soundEnabled?: boolean;
  shortcutsEnabled?: boolean;
  emailNotifications?: boolean;
  mfaEnabled: boolean;
  emailVerified?: boolean;
  authProvider?: 'google' | 'password';
}

export interface AuthOrg {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string;
  role: Role;
  isDemo: boolean;
  permissions?: string[];
}

interface AuthContextValue {
  user: AuthUser | null;
  organizations: AuthOrg[];
  activeOrg: AuthOrg | null;
  loading: boolean;
  online: boolean;
  refreshMe: () => Promise<void>;
  switchOrg: (orgId: string) => void;
  setSession: (data: { accessToken: string; user: AuthUser; organizations: AuthOrg[] }) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organizations, setOrganizations] = useState<AuthOrg[]>([]);
  const [activeOrgId, setActiveOrgIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);

  const syncOrgs = useCallback((orgs: AuthOrg[]) => {
    setOrganizations(orgs);
    const saved = getActiveOrgId();
    const match = orgs.find((o) => o.id === saved) ?? orgs[0] ?? null;
    if (match) {
      setActiveOrgId(match.id);
      setActiveOrgIdState(match.id);
    } else {
      setActiveOrgId(null);
      setActiveOrgIdState(null);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: AuthUser; organizations: AuthOrg[] }>('/api/v1/auth/me');
      setUser(data.user);
      syncOrgs(data.organizations);
    } catch (err) {
      // Only wipe session on explicit auth rejection, never on transient network/5xx blips
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setUser(null);
        setOrganizations([]);
        setAccessToken(null);
      }
    } finally {
      setLoading(false);
    }
  }, [syncOrgs]);

  useEffect(() => {
    void refreshMe();
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setOnline(navigator.onLine);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshMe]);

  const setSession = useCallback(
    (data: { accessToken: string; user: AuthUser; organizations: AuthOrg[] }) => {
      setAccessToken(data.accessToken);
      setUser(data.user);
      syncOrgs(data.organizations);
      setLoading(false);
    },
    [syncOrgs]
  );

  const switchOrg = useCallback((orgId: string) => {
    setActiveOrgId(orgId);
    setActiveOrgIdState(orgId);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST', skipAuthRefresh: true });
    } catch {
      // clear locally regardless
    }
    setAccessToken(null);
    setActiveOrgId(null);
    setUser(null);
    setOrganizations([]);
    setActiveOrgIdState(null);
  }, []);

  const activeOrg = organizations.find((o) => o.id === activeOrgId) ?? organizations[0] ?? null;

  return (
    <AuthContext.Provider
      value={{ user, organizations, activeOrg, loading, online, refreshMe, switchOrg, setSession, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
