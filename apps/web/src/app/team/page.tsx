'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { apiRequest, formatRelativeTime } from '@/lib/api';

interface Member {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: string;
  mfaEnabled: boolean;
}

interface AuditItem {
  id: string;
  action: string;
  resourceType: string;
  actorName: string;
  actorEmail: string;
  createdAt: string;
}

export default function TeamPage() {
  const { activeOrg } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [audit, setAudit] = useState<AuditItem[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'developer' | 'admin' | 'viewer'>('developer');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const mems = await apiRequest<Member[]>('/api/v1/orgs/members');
      setMembers(mems);
      try {
        const aud = await apiRequest<{ items: AuditItem[] }>('/api/v1/orgs/audit-logs?limit=20');
        setAudit(aud.items);
      } catch {
        setAudit([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load team');
    }
  }, [activeOrg]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ id: string; devOnlyInviteToken?: string }>('/api/v1/orgs/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setNotice(
        res.devOnlyInviteToken
          ? `Invitation created (dev token: ${res.devOnlyInviteToken.slice(0, 12)}…)`
          : 'Invitation sent.'
      );
      setInviteEmail('');
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invite failed');
    }
  }

  return (
    <AppShell title="Team & Audit Log" subtitle="Role-based access control and immutable organization audit events">
      {error && (
        <div className="neo-panel border-[#FB7185]/40 p-4 mb-5 text-xs text-[#FB7185]">{error}</div>
      )}
      {notice && (
        <div className="neo-panel border-[#4ADE80]/40 p-4 mb-5 text-xs text-[#4ADE80] font-mono">{notice}</div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 space-y-6">
          <form onSubmit={handleInvite} className="neo-surface p-5 space-y-3">
            <h2 className="text-sm font-medium">Invite Member</h2>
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
                <option value="admin" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">Admin</option>
                <option value="viewer" className="bg-[var(--surface-solid)] text-[var(--text-primary)]">Viewer</option>
              </select>
              <button type="submit" className="neo-btn-primary text-xs">Invite</button>
            </div>
          </form>

          <div className="neo-surface p-5 space-y-3">
            <h2 className="text-sm font-medium">Members ({members.length})</h2>
            <div className="space-y-2">
              {members.map((m) => (
                <div key={m.membershipId} className="neo-inset px-4 py-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-medium text-[#F5F3FA]">{m.name}</div>
                    <div className="text-[11px] text-[#A09DAC]">{m.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {m.mfaEnabled && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#4ADE80]/15 text-[#4ADE80]">MFA</span>
                    )}
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#292936] text-[#A78BFA] uppercase font-mono">
                      {m.role}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 neo-surface p-5 space-y-3">
          <h2 className="text-sm font-medium">Audit Log</h2>
          {audit.length === 0 ? (
            <p className="text-xs text-[#A09DAC]">No audit records visible for your role.</p>
          ) : (
            <div className="space-y-2 max-h-[480px] overflow-y-auto">
              {audit.map((a) => (
                <div key={a.id} className="neo-inset px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-[#F5F3FA]">{a.action}</div>
                    <div className="text-[11px] text-[#A09DAC] truncate">{a.actorName} · {a.resourceType}</div>
                  </div>
                  <span className="text-[10px] text-[#6E6B7B] shrink-0">{formatRelativeTime(a.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
