import React from 'react';
import { DocsShell } from '@/components/DocsShell';

export const metadata = {
  title: 'REST & WebSocket API reference',
  description: 'Complete endpoint catalog for BugSnap authentication, ingestion, replay, bugs, teams, and downloads.',
};

const ENDPOINTS = [
  ['POST', '/api/v1/auth/register', 'Public', 'Register account + isolated org (optional reCAPTCHA v2)'],
  ['POST', '/api/v1/auth/login', 'Public', 'Sign in with email/password + optional TOTP MFA'],
  ['GET', '/api/v1/auth/google/start', 'Public', 'Begin Google OAuth 2.0 consent flow with CSRF state'],
  ['POST', '/api/v1/auth/refresh', 'Cookie', 'Rotate refresh token with family reuse detection'],
  ['PATCH', '/api/v1/auth/profile', 'Bearer', 'Update name, bio, avatar URL, theme, sound, shortcuts'],
  ['POST', '/api/v1/auth/avatar', 'Bearer', 'Upload PNG/JPG/WEBP avatar (≤ 2 MiB, nosniff)'],
  ['POST', '/api/v1/ingest/batches', 'API Key', 'Idempotent event batch ingestion (202 Accepted)'],
  ['GET', '/api/v1/dashboard/stats', 'Bearer', 'Org-scoped KPI metrics, 7-day trends, queue stats'],
  ['GET', '/api/v1/recordings', 'Bearer', 'Paginated session list with project/error/search filters'],
  ['GET', '/api/v1/recordings/:id/events', 'Bearer', 'Ordered declarative replay event timeline'],
  ['POST', '/api/v1/bugs', 'Bearer', 'Create bug report linked to optional recording'],
  ['POST', '/api/v1/bugs/:id/attachments', 'Bearer', 'Upload file attachment (signed 5-min download URL)'],
  ['GET', '/api/v1/downloads/info', 'Public', 'List official SDK/MV3/schema downloads + SHA-256'],
  ['GET', '/api/v1/downloads/:artifactId', 'Public', 'Download packaged bundle as attachment'],
  ['POST', '/api/v1/newsletter/subscribe', 'Public', 'Subscribe email via Resend with confirmation'],
  ['WS', '/ws/live', 'Token', 'Authenticated real-time org event stream'],
];

export default function ApiReferencePage() {
  return (
    <DocsShell
      title="REST & WebSocket API reference"
      description="All responses follow a typed envelope ({ ok: true, data, requestId } or { ok: false, error, requestId }) with strict Zod validation."
    >
      <div className="neo-surface overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
            <tr>
              <th className="py-3 px-4 font-medium">Method</th>
              <th className="py-3 px-4 font-medium">Endpoint</th>
              <th className="py-3 px-4 font-medium">Auth</th>
              <th className="py-3 px-4 font-medium">Description</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)]">
            {ENDPOINTS.map(([m, p, a, d]) => (
              <tr key={m + p}>
                <td className="py-2.5 px-4 font-mono text-[12px] text-[var(--accent-primary)]">{m}</td>
                <td className="py-2.5 px-4 font-mono text-[12px] text-[var(--text-primary)]">{p}</td>
                <td className="py-2.5 px-4 font-mono text-[11px]">{a}</td>
                <td className="py-2.5 px-4">{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DocsShell>
  );
}
