import { FastifyReply, FastifyRequest } from 'fastify';
import { Errors, Permission, Role, hasPermission } from '@bugsnap/shared';
import { getDb, nowIso } from '../db/database.js';
import { hashApiKey, verifyAccessToken } from '../services/crypto.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  sessionId: string;
  mfaEnabled: boolean;
}

export interface OrgContext {
  organizationId: string;
  role: Role;
}

export interface ApiKeyContext {
  id: string;
  organizationId: string;
  projectId: string;
  scopes: string[];
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
    orgCtx?: OrgContext;
    apiKeyCtx?: ApiKeyContext;
  }
}

export const ACCESS_COOKIE = 'bugsnap_at';
export const REFRESH_COOKIE = 'bugsnap_rt';

function extractAccessToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = request.cookies?.[ACCESS_COOKIE];
  return cookieToken ?? null;
}

export async function requireAuth(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = extractAccessToken(request);
  if (!token) {
    throw Errors.unauthorized();
  }

  const payload = verifyAccessToken(token);
  if (!payload) {
    throw Errors.unauthorized('Access token is invalid or expired');
  }

  const db = getDb();
  const session = db
    .prepare(`SELECT id, user_id, revoked_at, expires_at FROM auth_sessions WHERE id = ? AND user_id = ?`)
    .get(payload.sid, payload.sub) as
    | { id: string; user_id: string; revoked_at: string | null; expires_at: string }
    | undefined;

  if (!session || session.revoked_at || session.expires_at < nowIso()) {
    throw Errors.unauthorized('Session has been revoked or expired');
  }

  const user = db
    .prepare(`SELECT id, email, name, mfa_enabled FROM users WHERE id = ?`)
    .get(payload.sub) as
    | { id: string; email: string; name: string; mfa_enabled: number }
    | undefined;

  if (!user) {
    throw Errors.unauthorized();
  }

  request.authUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    sessionId: session.id,
    mfaEnabled: Boolean(user.mfa_enabled),
  };
}

export function resolveOrgMembership(request: FastifyRequest, orgIdParam?: string): OrgContext {
  if (!request.authUser) throw Errors.unauthorized();
  const db = getDb();

  const requestedOrgId =
    orgIdParam ||
    (request.headers['x-organization-id'] as string | undefined) ||
    undefined;

  let membership: { organization_id: string; role: Role } | undefined;

  if (requestedOrgId) {
    membership = db
      .prepare(`SELECT organization_id, role FROM memberships WHERE user_id = ? AND organization_id = ?`)
      .get(request.authUser.id, requestedOrgId) as { organization_id: string; role: Role } | undefined;
    if (!membership) {
      throw Errors.forbidden('You do not have access to this organization');
    }
  } else {
    membership = db
      .prepare(
        `SELECT organization_id, role FROM memberships WHERE user_id = ? ORDER BY created_at ASC LIMIT 1`
      )
      .get(request.authUser.id) as { organization_id: string; role: Role } | undefined;
    if (!membership) {
      throw Errors.forbidden('No organization membership found');
    }
  }

  const ctx: OrgContext = { organizationId: membership.organization_id, role: membership.role };
  request.orgCtx = ctx;
  return ctx;
}

export function requirePermission(permission: Permission, orgIdGetter?: (req: FastifyRequest) => string | undefined) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await requireAuth(request, reply);
    const ctx = resolveOrgMembership(request, orgIdGetter?.(request));
    if (!hasPermission(ctx.role, permission)) {
      throw Errors.forbidden(`Missing required permission: ${permission}`);
    }
  };
}

export async function requireApiKey(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const headerKey = request.headers['x-bugsnap-key'];
  const keyStr = typeof headerKey === 'string' ? headerKey.trim() : '';
  if (!keyStr || !keyStr.startsWith('bsk_')) {
    throw Errors.unauthorized('Valid X-Bugsnap-Key header is required');
  }

  const db = getDb();
  const keyHash = hashApiKey(keyStr);
  const row = db
    .prepare(
      `SELECT id, organization_id, project_id, scopes, expires_at, revoked_at
       FROM api_keys WHERE key_hash = ?`
    )
    .get(keyHash) as
    | {
        id: string;
        organization_id: string;
        project_id: string;
        scopes: string;
        expires_at: string | null;
        revoked_at: string | null;
      }
    | undefined;

  if (!row || row.revoked_at || (row.expires_at && row.expires_at < nowIso())) {
    throw Errors.unauthorized('API key is invalid, expired, or revoked');
  }

  const scopes = row.scopes.split(',').map((s) => s.trim()).filter(Boolean);
  if (!scopes.includes('ingest')) {
    throw Errors.forbidden('API key does not have ingest scope');
  }

  db.prepare(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`).run(nowIso(), row.id);

  request.apiKeyCtx = {
    id: row.id,
    organizationId: row.organization_id,
    projectId: row.project_id,
    scopes,
  };
}
