'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ThemePreference } from '@bugsnap/shared';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { usePreferences } from '@/components/PreferencesProvider';
import { IconShield } from '@/components/icons';
import { API_BASE, apiRequest, formatRelativeTime } from '@/lib/api';
import { playSound } from '@/lib/sound';

interface SessionRow {
  id: string;
  userAgent: string;
  ipAddress: string;
  revokedAt: string | null;
  createdAt: string;
  current: boolean;
}

const THEMES: Array<{ id: ThemePreference; label: string; desc: string; swatch: string }> = [
  { id: 'system', label: 'System (default)', desc: 'Auto-switches between Paper Studio and Ember Graphite', swatch: 'linear-gradient(135deg,#ECEEF2 50%,#0C0E12 50%)' },
  { id: 'spatial-light', label: 'Paper Studio', desc: 'Crisp white, cool gray, and ember orange', swatch: 'linear-gradient(135deg,#FFFFFF 55%,#C8430D 55%)' },
  { id: 'spatial-dark', label: 'Ember Graphite', desc: 'Charcoal spatial planes and ember orange', swatch: 'linear-gradient(135deg,#171B22 55%,#F97316 55%)' },
  { id: 'linear-obsidian', label: 'Linear Obsidian', desc: 'Deep #010102 obsidian canvas and #5e6ad2 indigo', swatch: 'linear-gradient(135deg,#010102 55%,#5e6ad2 55%)' },
  { id: 'cyber-amber', label: 'Cyber Amber', desc: 'Tactical telemetry dark with amber and emerald signals', swatch: 'linear-gradient(135deg,#07090C 55%,#F59E0B 55%)' },
];

export default function SettingsPage() {
  const { user, refreshMe } = useAuth();
  const {
    themePreference,
    soundEnabled,
    shortcutsEnabled,
    setThemePreference,
    setSoundEnabled,
    setShortcutsEnabled,
  } = usePreferences();

  const [name, setName] = useState(user?.name ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [emailNotifications, setEmailNotifications] = useState(user?.emailNotifications ?? true);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setBio(user.bio ?? '');
    setAvatarUrl(user.avatarUrl ?? '');
    setEmailNotifications(user.emailNotifications ?? true);
  }, [user]);

  const loadSessions = useCallback(async () => {
    try {
      const list = await apiRequest<SessionRow[]>('/api/v1/auth/sessions');
      setSessions(list);
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/v1/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          bio: bio.trim(),
          avatarUrl: avatarUrl.trim(),
          emailNotifications,
        }),
      });
      await refreshMe();
      playSound('success');
      setNotice('Profile saved and synced to your account.');
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSaving(false);
    }
  }

  async function uploadAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (const b of bytes) binary += String.fromCharCode(b);
      const res = await apiRequest<{ avatarUrl: string }>('/api/v1/auth/avatar', {
        method: 'POST',
        body: JSON.stringify({
          mimeType: file.type || 'image/png',
          contentBase64: btoa(binary),
        }),
      });
      setAvatarUrl(res.avatarUrl);
      await refreshMe();
      playSound('success');
      setNotice('Profile picture updated.');
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Avatar upload failed');
    }
  }

  async function sendTestEmail() {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ sent: boolean; configured: boolean; reason?: string }>(
        '/api/v1/notifications/test',
        { method: 'POST' }
      );
      if (res.sent) {
        playSound('success');
        setNotice('Test neomorphic email sent via Resend!');
      } else {
        setNotice(res.reason || 'Configure RESEND_API_KEY in .env to enable live email delivery.');
      }
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Test email failed');
    }
  }

  async function setupMfa() {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ secret: string }>('/api/v1/auth/mfa/setup', { method: 'POST' });
      setMfaSecret(res.secret);
      setNotice('Add the secret to your authenticator app, then enter a 6-digit code.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA setup failed');
    }
  }

  async function enableMfa(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/v1/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode }),
      });
      setMfaSecret('');
      setMfaCode('');
      playSound('success');
      setNotice('TOTP MFA enabled.');
      void refreshMe();
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Verification failed');
    }
  }

  async function disableMfa(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/v1/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode }),
      });
      setMfaCode('');
      playSound('click');
      setNotice('TOTP MFA disabled.');
      void refreshMe();
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to disable MFA');
    }
  }

  async function revokeSession(id: string) {
    setError('');
    try {
      await apiRequest(`/api/v1/auth/sessions/${id}`, { method: 'DELETE' });
      playSound('click');
      void loadSessions();
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to revoke session');
    }
  }

  const avatarPreview = avatarUrl
    ? avatarUrl.startsWith('http')
      ? avatarUrl
      : `${API_BASE}${avatarUrl}`
    : '';

  return (
    <AppShell
      title="Profile, Themes & Security"
      subtitle="Personalize your avatar, bio, theme, sound effects, keyboard shortcuts, notifications, and MFA"
    >
      {error && (
        <div className="neo-panel border-[#FB7185]/40 p-4 mb-5 text-xs text-[#FB7185]">{error}</div>
      )}
      {notice && (
        <div className="neo-panel border-[#4ADE80]/40 p-4 mb-5 text-xs text-[#4ADE80]">{notice}</div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Profile + Two-Factor Auth */}
        <div className="lg:col-span-6 space-y-6">
          <form onSubmit={saveProfile} className="neo-surface p-6 space-y-4">
            <h2 className="text-[15px] font-medium">Profile</h2>

            <div className="flex flex-wrap items-center gap-4">
              {avatarPreview ? (
                <img
                  src={avatarPreview}
                  alt="Profile avatar"
                  className="w-16 h-16 rounded-2xl object-cover border border-[var(--border-strong)]"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl neo-inset flex items-center justify-center text-lg font-medium text-[var(--accent-primary)]">
                  {(name || 'U').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="space-y-1.5">
                <label className="neo-btn-secondary h-9 px-3.5 text-[13px] cursor-pointer">
                  Upload photo
                  <input type="file" className="hidden" accept="image/png,image/jpeg,image/webp" onChange={uploadAvatar} />
                </label>
                <p className="text-[12px] text-[var(--text-muted)]">PNG, JPG, or WEBP up to 2 MiB</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[13px] text-[var(--text-secondary)]">Display name</label>
              <input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className="neo-input" />
            </div>

            <div className="space-y-1.5">
              <label className="text-[13px] text-[var(--text-secondary)]">Bio</label>
              <textarea rows={2} maxLength={280} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Short bio" className="neo-input" />
            </div>

            <div className="space-y-1.5">
              <label className="text-[13px] text-[var(--text-secondary)]">Avatar HTTPS URL</label>
              <input type="url" value={avatarUrl.startsWith('http') ? avatarUrl : ''} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://..." className="neo-input font-mono text-[13px]" />
            </div>

            <label className="neo-inset px-3.5 py-3 flex items-center justify-between cursor-pointer text-[13px]">
              <span>Email notifications</span>
              <input type="checkbox" checked={emailNotifications} onChange={(e) => setEmailNotifications(e.target.checked)} className="accent-[var(--accent-primary)] w-4 h-4" />
            </label>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button type="submit" disabled={saving} className="neo-btn-primary text-[13px]">
                {saving ? 'Saving' : 'Save profile'}
              </button>
              <button type="button" onClick={() => void sendTestEmail()} className="neo-btn-secondary text-[13px]">
                Send test email
              </button>
              <a
                href={`${API_BASE}/api/v1/notifications/email-preview`}
                target="_blank"
                rel="noreferrer"
                className="neo-btn-secondary text-[13px]"
              >
                Preview email
              </a>
            </div>
          </form>

          {/* MFA */}
          <div className="neo-surface p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-medium flex items-center gap-2">
                <IconShield size={16} className="text-[var(--status-success)]" /> Two-factor auth (MFA)
              </h2>
              <span className={`text-[11px] font-mono px-2 py-0.5 rounded-[6px] ${user?.mfaEnabled ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]' : 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'}`}>
                {user?.mfaEnabled ? 'Enabled' : 'Optional'}
              </span>
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              RFC 6238 TOTP secrets are encrypted at rest with AES-256-GCM.
            </p>
            {!user?.mfaEnabled && !mfaSecret && (
              <button type="button" onClick={() => void setupMfa()} className="neo-btn-primary text-[13px]">
                Configure authenticator app
              </button>
            )}
            {user?.mfaEnabled && (
              <form onSubmit={disableMfa} className="space-y-3 pt-1">
                <div className="text-[12px] text-[var(--text-secondary)]">
                  Enter a 6-digit code from your authenticator app to disable 2FA:
                </div>
                <div className="flex gap-2">
                  <input
                    required
                    maxLength={6}
                    inputMode="numeric"
                    placeholder="6-digit code"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                    className="neo-input font-mono tracking-widest flex-1"
                  />
                  <button type="submit" className="neo-btn-secondary text-[13px] text-[var(--status-error)] shrink-0">
                    Disable 2FA
                  </button>
                </div>
              </form>
            )}
            {mfaSecret && (
              <form onSubmit={enableMfa} className="space-y-3">
                <div className="neo-inset p-3 text-[12px] font-mono text-[var(--accent-primary)] break-all flex items-center justify-between gap-2">
                  <span>Secret: {mfaSecret}</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(mfaSecret);
                      playSound('click');
                      setNotice('TOTP secret copied.');
                    }}
                    className="neo-btn-secondary h-7 px-2.5 text-[11px] shrink-0"
                  >
                    Copy
                  </button>
                </div>
                <input
                  required
                  maxLength={6}
                  inputMode="numeric"
                  placeholder="6-digit code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                  className="neo-input font-mono tracking-widest"
                />
                <button type="submit" className="neo-btn-primary text-[13px] w-full">
                  Verify and enable MFA
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Right column: Theme + Sound/Shortcuts + Active Sessions */}
        <div className="lg:col-span-6 space-y-6">
          <div className="neo-surface p-6 space-y-3.5">
            <h2 className="text-[15px] font-medium">Appearance and theme</h2>
            <div className="space-y-2.5">
              {THEMES.map((t) => {
                const active = themePreference === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setThemePreference(t.id)}
                    className={`w-full text-left px-4 py-3 rounded-[12px] flex items-center justify-between gap-3 transition-colors border ${
                      active
                        ? 'bg-[var(--surface-solid)] border-[var(--accent-primary)] shadow-[0_0_0_2px_var(--accent-soft)]'
                        : 'bg-[var(--surface-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-9 h-9 rounded-[8px] border border-[var(--border-strong)] shrink-0"
                        style={{ background: t.swatch }}
                      />
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium text-[var(--text-primary)]">{t.label}</div>
                        <div className="text-[12px] text-[var(--text-muted)]">{t.desc}</div>
                      </div>
                    </div>
                    {active && (
                      <span className="font-mono text-[11px] text-[var(--accent-primary)] shrink-0">Active</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="neo-surface p-6 space-y-3">
            <h2 className="text-[15px] font-medium">Sound and shortcuts</h2>
            <label className="neo-inset px-4 py-3 flex items-center justify-between gap-3 cursor-pointer text-[13px]">
              <div>
                <div className="font-medium text-[var(--text-primary)]">Synthesized sound effects</div>
                <div className="text-[12px] text-[var(--text-muted)]">Subtle feedback for clicks, toggles, and modals</div>
              </div>
              <input
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => setSoundEnabled(e.target.checked)}
                className="accent-[var(--accent-primary)] w-4 h-4 shrink-0"
              />
            </label>
            <label className="neo-inset px-4 py-3 flex items-center justify-between gap-3 cursor-pointer text-[13px]">
              <div>
                <div className="font-medium text-[var(--text-primary)]">Keyboard shortcuts</div>
                <div className="text-[12px] text-[var(--text-muted)]">Use Ctrl/Cmd+K, G+D/R/B/P/T/S, and ?</div>
              </div>
              <input
                type="checkbox"
                checked={shortcutsEnabled}
                onChange={(e) => setShortcutsEnabled(e.target.checked)}
                className="accent-[var(--accent-primary)] w-4 h-4 shrink-0"
              />
            </label>
          </div>

          <div className="neo-surface p-6 space-y-3.5">
            <h2 className="text-[15px] font-medium">Active sessions</h2>
            <div className="space-y-2.5 max-h-64 overflow-y-auto">
              {sessions.map((s) => (
                <div key={s.id} className="neo-inset px-4 py-3 flex items-center justify-between gap-3 text-[13px]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[12px] text-[var(--text-primary)] truncate">{s.id}</span>
                      {s.current && (
                        <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-[5px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">current</span>
                      )}
                      {s.revokedAt && (
                        <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-[5px] bg-[var(--status-error-bg)] text-[var(--status-error)]">revoked</span>
                      )}
                    </div>
                    <div className="text-[12px] text-[var(--text-muted)] truncate mt-0.5">
                      {s.ipAddress} · {formatRelativeTime(s.createdAt)}
                    </div>
                  </div>
                  {!s.revokedAt && !s.current && (
                    <button
                      type="button"
                      onClick={() => void revokeSession(s.id)}
                      className="neo-btn-secondary h-8 text-[12px] px-3 text-[var(--status-error)] shrink-0"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
