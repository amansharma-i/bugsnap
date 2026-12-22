'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { canManageRole, Role } from '@bugsnap/shared';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { API_BASE, apiRequest, formatRelativeTime } from '@/lib/api';
import { playSound } from '@/lib/sound';

interface Member {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  mfaEnabled: boolean;
  joinedAt: string;
}

interface InvitationItem {
  id: string;
  email: string;
  role: Role;
  status: string;
  expiresAt: string;
  createdAt: string;
  invitedBy: string;
}

interface AuditItem {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  actorName: string;
  actorEmail: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface AuditResponse {
  items: AuditItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

function resolveLogoUrl(url?: string): string {
  if (!url) return '';
  return url.startsWith('http') ? url : `${API_BASE}${url}`;
}

function TeamInner() {
  const searchParams = useSearchParams();
  const { user, activeOrg, organizations, switchOrg, refreshMe } = useAuth();

  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [audit, setAudit] = useState<AuditItem[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [auditQuery, setAuditQuery] = useState('');

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'developer' | 'admin' | 'viewer'>('developer');
  const [lastInviteUrl, setLastInviteUrl] = useState('');

  // Create workspace form
  const [showCreateOrg, setShowCreateOrg] = useState(searchParams.get('new') === '1');
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgLogoUrl, setNewOrgLogoUrl] = useState('');

  // Edit current workspace
  const [orgName, setOrgName] = useState(activeOrg?.name ?? '');
  const [orgLogoUrl, setOrgLogoUrl] = useState(activeOrg?.logoUrl ?? '');

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const myRole: Role = activeOrg?.role ?? 'viewer';
  const canInvite = myRole === 'owner' || myRole === 'admin';
  const canEditOrg = myRole === 'owner' || myRole === 'admin';
  const canUpdateRoles = myRole === 'owner' || myRole === 'admin';

  useEffect(() => {
    setOrgName(activeOrg?.name ?? '');
    setOrgLogoUrl(activeOrg?.logoUrl ?? '');
  }, [activeOrg?.id, activeOrg?.name, activeOrg?.logoUrl]);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setShowCreateOrg(true);
    }
  }, [searchParams]);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const mems = await apiRequest<Member[]>('/api/v1/orgs/members');
      setMembers(mems);

      if (canInvite) {
        try {
          const invs = await apiRequest<InvitationItem[]>('/api/v1/orgs/invitations');
          setInvitations(invs);
        } catch {
          setInvitations([]);
        }
      } else {
        setInvitations([]);
      }

      try {
        const qParam = auditQuery.trim() ? `&q=${encodeURIComponent(auditQuery.trim())}` : '';
        const aud = await apiRequest<AuditResponse>(
          `/api/v1/orgs/audit-logs?page=${auditPage}&limit=15${qParam}`
        );
        setAudit(aud.items);
        setAuditTotalPages(aud.pagination.totalPages);
      } catch {
        setAudit([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace data');
    }
  }, [activeOrg, canInvite, auditPage, auditQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const created = await apiRequest<{ id: string; name: string }>('/api/v1/orgs', {
        method: 'POST',
        body: JSON.stringify({
          name: newOrgName.trim(),
          ...(newOrgLogoUrl.trim() ? { logoUrl: newOrgLogoUrl.trim() } : {}),
        }),
      });
      await refreshMe();
      switchOrg(created.id);
      playSound('success');
      setNotice(`Workspace "${created.name}" created and activated.`);
      setNewOrgName('');
      setNewOrgLogoUrl('');
      setShowCreateOrg(false);
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to create workspace');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateOrg(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await apiRequest('/api/v1/orgs/current', {
        method: 'PATCH',
        body: JSON.stringify({
          name: orgName.trim(),
          logoUrl: orgLogoUrl.trim(),
        }),
      });
      await refreshMe();
      playSound('success');
      setNotice('Workspace branding updated.');
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to update workspace');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('Workspace logo must be under 2 MiB.');
      return;
    }
    setError('');
    setNotice('');
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = String(reader.result || '');
        const base64 = result.split(',')[1] || '';
        const mimeType =
          file.type === 'image/jpeg' || file.type === 'image/webp' ? file.type : 'image/png';
        const res = await apiRequest<{ logoUrl: string }>('/api/v1/orgs/current/logo', {
          method: 'POST',
          body: JSON.stringify({ mimeType, contentBase64: base64 }),
        });
        setOrgLogoUrl(res.logoUrl);
        await refreshMe();
        playSound('success');
        setNotice('Workspace logo uploaded.');
      } catch (err) {
        playSound('error');
        setError(err instanceof Error ? err.message : 'Logo upload failed');
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLastInviteUrl('');
    try {
      const res = await apiRequest<{
        id: string;
        inviteUrl: string;
        emailSent: boolean;
        emailReason?: string;
      }>('/api/v1/orgs/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      playSound('success');
      setLastInviteUrl(res.inviteUrl);
      setNotice(
        res.emailSent
          ? `Invitation email sent to ${inviteEmail}. You can also copy the invite link below.`
          : `Invitation created (${res.emailReason || 'email skipped'}). Share the invite link below.`
      );
      setInviteEmail('');
      void load();
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Invite failed');
    }
  }

  async function handleRevokeInvite(id: string) {
    setError('');
    try {
      await apiRequest(`/api/v1/orgs/invitations/${id}`, { method: 'DELETE' });
      playSound('click');
      setNotice('Invitation revoked.');
      void load();
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to revoke invitation');
    }
  }

  async function handleRoleChange(membershipId: string, nextRole: Role) {
    setError('');
    try {
      await apiRequest(`/api/v1/orgs/members/${membershipId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      playSound('toggle');
      setNotice('Member role updated.');
      void load();
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to update member role');
    }
  }

  async function handleRemoveMember(membershipId: string, memberName: string) {
    setError('');
    try {
      await apiRequest(`/api/v1/orgs/members/${membershipId}`, { method: 'DELETE' });
      playSound('click');
      setNotice(`Removed ${memberName} from workspace.`);
      void load();
    } catch (err) {
      playSound('error');
      setError(err instanceof Error ? err.message : 'Unable to remove member');
    }
  }

  function copyInviteLink() {
    if (!lastInviteUrl) return;
    void navigator.clipboard.writeText(lastInviteUrl);
    playSound('success');
    setNotice('Invitation link copied to clipboard.');
  }

  function exportAuditJson() {
    const blob = new Blob([JSON.stringify(audit, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bugsnap-audit-${activeOrg?.slug ?? 'workspace'}-p${auditPage}.json`;
    a.click();
    URL.revokeObjectURL(url);
    playSound('click');
  }

  const activeLogoSrc = resolveLogoUrl(orgLogoUrl || activeOrg?.logoUrl);

  return (
    <AppShell
      title="Workspaces, Team & Audit"
      subtitle="Switch or create workspaces, customize branding, invite teammates, manage RBAC roles, and inspect audit logs"
      actions={
        <button
          type="button"
          onClick={() => {
            playSound('open');
            setShowCreateOrg((v) => !v);
          }}
          className="btn-ember h-9 px-3.5 text-[12px]"
        >
          {showCreateOrg ? 'Close creator' : '+ New workspace'}
        </button>
      }
    >
      {error && (
        <div className="neo-panel border-[var(--status-error)]/40 p-4 mb-5 text-xs text-[var(--status-error)]">
          {error}
        </div>
      )}
      {notice && (
        <div className="neo-panel border-[var(--status-success)]/40 p-4 mb-5 text-xs text-[var(--status-success)] space-y-2">
          <div>{notice}</div>
          {lastInviteUrl && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                readOnly
                value={lastInviteUrl}
                className="neo-input flex-1 font-mono text-[11px] py-1.5"
              />
              <button type="button" onClick={copyInviteLink} className="neo-btn-secondary h-8 px-3 text-[11px]">
                Copy invite link
              </button>
            </div>
          )}
        </div>
      )}

      {/* Workspace Switcher + Optional Create Form */}
      <div className="neo-surface p-5 mb-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-medium">Your workspaces ({organizations.length})</h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Click any workspace to switch context across projects, recordings, and team permissions.
            </p>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {organizations.map((org) => {
            const isCurrent = org.id === activeOrg?.id;
            const logo = resolveLogoUrl(org.logoUrl);
            return (
              <button
                key={org.id}
                type="button"
                onClick={() => {
                  if (!isCurrent) {
                    playSound('toggle');
                    switchOrg(org.id);
                  }
                }}
                className={`text-left p-3.5 rounded-[12px] border flex items-center justify-between gap-3 transition-colors ${
                  isCurrent
                    ? 'bg-[var(--surface-solid)] border-[var(--accent-primary)] shadow-[0_0_0_2px_var(--accent-soft)]'
                    : 'bg-[var(--surface-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {logo ? (
                    <img
                      src={logo}
                      alt={org.name}
                      className="w-9 h-9 rounded-[9px] object-cover border border-[var(--border-strong)] shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-[9px] neo-inset flex items-center justify-center text-xs font-semibold text-[var(--accent-primary)] shrink-0">
                      {org.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">{org.name}</div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] capitalize">{org.role}</div>
                  </div>
                </div>
                {isCurrent && (
                  <span className="font-mono text-[10px] text-[var(--accent-primary)] shrink-0">Active</span>
                )}
              </button>
            );
          })}
        </div>

        {showCreateOrg && (
          <form onSubmit={handleCreateOrg} className="neo-inset p-4 rounded-[12px] space-y-3">
            <div className="text-[13px] font-medium">Create a new workspace</div>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                required
                minLength={2}
                maxLength={80}
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="Workspace name (e.g. Acme Mobile)"
                className="neo-input text-xs"
              />
              <input
                type="url"
                value={newOrgLogoUrl}
                onChange={(e) => setNewOrgLogoUrl(e.target.value)}
                placeholder="Optional logo HTTPS URL"
                className="neo-input text-xs font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreateOrg(false)} className="neo-btn-secondary h-9 px-3 text-xs">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="neo-btn-primary h-9 px-4 text-xs">
                {busy ? 'Creating…' : 'Create & switch'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Workspace Branding + Invite + Members */}
        <div className="lg:col-span-6 space-y-6">
          {canEditOrg && (
            <form onSubmit={handleUpdateOrg} className="neo-surface p-5 space-y-4">
              <h2 className="text-sm font-medium">Workspace branding</h2>
              <div className="flex flex-wrap items-center gap-4">
                {activeLogoSrc ? (
                  <img
                    src={activeLogoSrc}
                    alt={activeOrg?.name || 'Workspace logo'}
                    className="w-14 h-14 rounded-xl object-cover border border-[var(--border-strong)] shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl neo-inset flex items-center justify-center text-sm font-semibold text-[var(--accent-primary)] shrink-0">
                    {(activeOrg?.name || 'W').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="neo-btn-secondary h-8 px-3 text-xs cursor-pointer">
                    Upload logo
                    <input
                      type="file"
                      className="hidden"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                    />
                  </label>
                  <p className="text-[11px] text-[var(--text-muted)]">PNG, JPG, or WEBP up to 2 MiB</p>
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[12px] text-[var(--text-secondary)]">Workspace name</label>
                  <input
                    required
                    minLength={2}
                    maxLength={80}
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="neo-input text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] text-[var(--text-secondary)]">Or logo HTTPS URL</label>
                  <input
                    type="url"
                    value={orgLogoUrl.startsWith('http') ? orgLogoUrl : ''}
                    onChange={(e) => setOrgLogoUrl(e.target.value)}
                    placeholder="https://..."
                    className="neo-input text-xs font-mono"
                  />
                </div>
              </div>
              <button type="submit" disabled={busy} className="neo-btn-primary h-9 px-4 text-xs">
                Save workspace
              </button>
            </form>
          )}

          {canInvite && (
            <form onSubmit={handleInvite} className="neo-surface p-5 space-y-3">
              <h2 className="text-sm font-medium">Invite member</h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                Sends an invitation email with a 7-day join link and generates a copyable link.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@company.dev"
                  className="neo-input flex-1 text-xs"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
                  className="neo-input w-auto text-xs"
                >
                  <option value="developer" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">Developer</option>
                  {myRole === 'owner' && (
                    <option value="admin" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">Admin</option>
                  )}
                  <option value="viewer" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">Viewer</option>
                </select>
                <button type="submit" className="neo-btn-primary text-xs">Send invite</button>
              </div>
            </form>
          )}

          <div className="neo-surface p-5 space-y-3">
            <h2 className="text-sm font-medium">Members ({members.length})</h2>
            <div className="space-y-2">
              {members.map((m) => {
                const isSelf = m.userId === user?.id;
                const manageable = !isSelf && canUpdateRoles && canManageRole(myRole, m.role);
                return (
                  <div key={m.membershipId} className="neo-inset px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text-primary)] flex items-center gap-2">
                        <span className="truncate">{m.name}</span>
                        {isSelf && <span className="text-[10px] font-mono text-[var(--text-muted)]">(you)</span>}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">{m.email}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {m.mfaEnabled && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--status-success-bg)] text-[var(--status-success)] font-mono">
                          MFA
                        </span>
                      )}
                      {manageable ? (
                        <>
                          <select
                            aria-label={`Role for ${m.name}`}
                            value={m.role}
                            onChange={(e) => void handleRoleChange(m.membershipId, e.target.value as Role)}
                            className="neo-input py-1 px-2 text-[11px] w-auto font-mono"
                          >
                            {myRole === 'owner' && (
                              <option value="admin" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">admin</option>
                            )}
                            <option value="developer" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">developer</option>
                            <option value="viewer" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">viewer</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleRemoveMember(m.membershipId, m.name)}
                            className="neo-btn-secondary h-7 px-2.5 text-[11px] text-[var(--status-error)]"
                          >
                            Remove
                          </button>
                        </>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] uppercase font-mono">
                          {m.role}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {canInvite && invitations.length > 0 && (
            <div className="neo-surface p-5 space-y-3">
              <h2 className="text-sm font-medium">Invitations ({invitations.length})</h2>
              <div className="space-y-2 max-h-[260px] overflow-y-auto">
                {invitations.map((inv) => (
                  <div key={inv.id} className="neo-inset px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] text-[var(--text-primary)] truncate">{inv.email}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {inv.role} · invited by {inv.invitedBy} · {formatRelativeTime(inv.createdAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                          inv.status === 'accepted'
                            ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                            : inv.status === 'pending'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                            : 'bg-[var(--surface-solid)] text-[var(--text-muted)]'
                        }`}
                      >
                        {inv.status}
                      </span>
                      {inv.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeInvite(inv.id)}
                          className="neo-btn-secondary h-7 px-2 text-[11px] text-[var(--status-error)]"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right column: Searchable Paginated Audit Log */}
        <div className="lg:col-span-6 neo-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Audit log</h2>
            <button
              type="button"
              onClick={exportAuditJson}
              disabled={audit.length === 0}
              className="neo-btn-secondary h-8 px-3 text-[11px]"
            >
              Export JSON
            </button>
          </div>

          <input
            type="search"
            value={auditQuery}
            onChange={(e) => {
              setAuditPage(1);
              setAuditQuery(e.target.value);
            }}
            placeholder="Filter by action, resource, or actor…"
            className="neo-input text-xs"
          />

          {audit.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">
              {myRole === 'owner' || myRole === 'admin'
                ? 'No audit events match your filter.'
                : 'Audit log is visible to workspace Owners and Admins.'}
            </p>
          ) : (
            <>
              <div className="space-y-2 max-h-[540px] overflow-y-auto">
                {audit.map((a) => (
                  <div key={a.id} className="neo-inset px-3.5 py-2.5 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-mono text-[11px] text-[var(--text-primary)]">{a.action}</div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        {a.actorName} ({a.actorEmail}) · {a.resourceType}
                        {a.ipAddress ? ` · ${a.ipAddress}` : ''}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                      {formatRelativeTime(a.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-xs">
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Page {auditPage} of {auditTotalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={auditPage <= 1}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    className="neo-btn-secondary h-8 px-3 text-[11px]"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={auditPage >= auditTotalPages}
                    onClick={() => setAuditPage((p) => p + 1)}
                    className="neo-btn-secondary h-8 px-3 text-[11px]"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export default function TeamPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--bg)]" />}>
      <TeamInner />
    </Suspense>
  );
}
