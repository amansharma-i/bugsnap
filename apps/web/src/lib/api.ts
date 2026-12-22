'use client';

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://localhost:4000';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly details?: unknown;

  constructor(message: string, status: number, code: string, requestId?: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

let accessTokenMemory: string | null = null;
let activeOrgIdMemory: string | null = null;

export function setAccessToken(token: string | null): void {
  accessTokenMemory = token;
  if (typeof window !== 'undefined') {
    try {
      if (token) sessionStorage.setItem('bugsnap_access_v1', token);
      else sessionStorage.removeItem('bugsnap_access_v1');
    } catch {
      // ignore storage errors
    }
  }
}

export function getAccessToken(): string | null {
  if (accessTokenMemory) return accessTokenMemory;
  if (typeof window !== 'undefined') {
    try {
      accessTokenMemory = sessionStorage.getItem('bugsnap_access_v1');
    } catch {
      // ignore
    }
  }
  return accessTokenMemory;
}

export function setActiveOrgId(orgId: string | null): void {
  activeOrgIdMemory = orgId;
  if (typeof window !== 'undefined') {
    if (orgId) localStorage.setItem('bugsnap_org_id', orgId);
    else localStorage.removeItem('bugsnap_org_id');
  }
}

export function getActiveOrgId(): string | null {
  if (activeOrgIdMemory) return activeOrgIdMemory;
  if (typeof window !== 'undefined') {
    activeOrgIdMemory = localStorage.getItem('bugsnap_org_id');
  }
  return activeOrgIdMemory;
}

let refreshInFlight: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) return false;
      const json = (await res.json()) as { ok: boolean; data?: { accessToken: string } };
      if (json.ok && json.data?.accessToken) {
        setAccessToken(json.data.accessToken);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function apiRequest<T>(
  path: string,
  options?: RequestInit & { skipAuthRefresh?: boolean }
): Promise<T> {
  const headers = new Headers(options?.headers);
  if (options?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const currentToken = getAccessToken();
  if (currentToken) {
    headers.set('Authorization', `Bearer ${currentToken}`);
  }
  const orgId = getActiveOrgId();
  if (orgId && !headers.has('X-Organization-Id')) {
    headers.set('X-Organization-Id', orgId);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiClientError(
      'Unable to reach BugSnap API server. Check your connection and confirm the API is running.',
      0,
      'NETWORK_ERROR'
    );
  }

  const noRefreshAuthPaths = [
    '/api/v1/auth/login',
    '/api/v1/auth/register',
    '/api/v1/auth/refresh',
    '/api/v1/auth/logout',
    '/api/v1/auth/password-reset/',
  ];
  const canRefresh =
    res.status === 401 &&
    !options?.skipAuthRefresh &&
    !noRefreshAuthPaths.some((p) => path.startsWith(p));

  if (canRefresh) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, skipAuthRefresh: true });
    }
  }

  let json: {
    ok?: boolean;
    data?: T;
    requestId?: string;
    error?: { code?: string; message?: string; details?: unknown };
  } = {};

  try {
    json = await res.json();
  } catch {
    // Non-JSON response
  }

  if (!res.ok || json.ok === false) {
    throw new ApiClientError(
      json.error?.message || `Request failed with HTTP ${res.status}`,
      res.status,
      json.error?.code || 'HTTP_ERROR',
      json.requestId,
      json.error?.details
    );
  }

  return json.data as T;
}

export function formatRelativeTime(isoOrMs: string | number): string {
  const ts = typeof isoOrMs === 'number' ? isoOrMs : new Date(isoOrMs).getTime();
  const diff = Math.max(0, Date.now() - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}
