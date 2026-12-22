import { FastifyInstance } from 'fastify';
import {
  Errors,
  canManageRole,
  createOrgSchema,
  inviteMemberSchema,
  paginationQuerySchema,
  updateMemberRoleSchema,
  updateOrgSchema,
  uploadAvatarSchema,
  Role,
} from '@bugsnap/shared';
import { config } from '../config.js';
import { getDb, nowIso, withTransaction } from '../db/database.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { ok } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/audit.js';
import { generateOpaqueToken, hashOpaqueToken, newId } from '../services/crypto.js';
import { sendTeamInvitationEmail } from '../services/email.js';
import { objectStorage } from '../services/storage.js';

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'org';
}

export async function orgRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/orgs', { preHandler: requireAuth }, async (request, reply) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT o.id, o.name, o.slug, o.logo_url, o.is_demo, o.created_at, m.role
         FROM memberships m
         JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = ?
         ORDER BY m.created_at ASC`
      )
      .all(request.authUser!.id) as Array<{
        id: string;
        name: string;
        slug: string;
        logo_url: string;
        is_demo: number;
        created_at: string;
        role: Role;
      }>;
    return ok(
      reply,
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        logoUrl: r.logo_url || '',
        role: r.role,
        isDemo: Boolean(r.is_demo),
        createdAt: r.created_at,
      }))
    );
  });

  app.post('/api/v1/orgs', { preHandler: requireAuth }, async (request, reply) => {
    const input = createOrgSchema.parse(request.body);
    const db = getDb();
    const orgId = newId('org');
    const baseSlug = input.slug ?? slugify(input.name);
    const taken = db.prepare(`SELECT id FROM organizations WHERE slug = ?`).get(baseSlug);
    const slug = taken ? `${baseSlug}-${orgId.slice(-4).toLowerCase()}` : baseSlug;
    const logoUrl = input.logoUrl ?? '';
    const ts = nowIso();

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO organizations (id, name, slug, logo_url, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)`
      ).run(orgId, input.name, slug, logoUrl, ts, ts);
      db.prepare(
        `INSERT INTO memberships (id, organization_id, user_id, role, created_at)
         VALUES (?, ?, ?, 'owner', ?)`
      ).run(newId('mem'), orgId, request.authUser!.id, ts);
      writeAuditLog(db, {
        organizationId: orgId,
        actorId: request.authUser!.id,
        action: 'org.created',
        resourceType: 'organization',
        resourceId: orgId,
        ipAddress: request.ip,
        metadata: { name: input.name },
      });
    });

    return ok(reply, { id: orgId, name: input.name, slug, logoUrl, role: 'owner', isDemo: false }, 201);
  });

  app.patch('/api/v1/orgs/current', { preHandler: requirePermission('org:update') }, async (request, reply) => {
    const input = updateOrgSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const updates: string[] = [];
    const params: Array<string> = [];

    if (input.name !== undefined) {
      updates.push('name = ?');
      params.push(input.name);
    }
    if (input.logoUrl !== undefined) {
      updates.push('logo_url = ?');
      params.push(input.logoUrl);
    }

    if (updates.length > 0) {
      updates.push('updated_at = ?');
      params.push(nowIso());
      params.push(orgId);
      db.prepare(`UPDATE organizations SET ${updates.join(', ')} WHERE id = ?`).run(...params);

      writeAuditLog(db, {
        organizationId: orgId,
        actorId: request.authUser!.id,
        action: 'org.updated',
        resourceType: 'organization',
        resourceId: orgId,
        ipAddress: request.ip,
        metadata: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.logoUrl !== undefined ? { logoUpdated: true } : {}),
        },
      });
    }

    const row = db
      .prepare(`SELECT id, name, slug, logo_url, is_demo, created_at FROM organizations WHERE id = ?`)
      .get(orgId) as { id: string; name: string; slug: string; logo_url: string; is_demo: number; created_at: string };
    return ok(reply, {
      id: row.id,
      name: row.name,
      slug: row.slug,
      logoUrl: row.logo_url || '',
      isDemo: Boolean(row.is_demo),
      createdAt: row.created_at,
    });
  });

  app.post(
    '/api/v1/orgs/current/logo',
    { bodyLimit: 4 * 1024 * 1024, preHandler: requirePermission('org:update') },
    async (request, reply) => {
      const input = uploadAvatarSchema.parse(request.body);
      const data = Buffer.from(input.contentBase64, 'base64');
      if (data.byteLength === 0 || data.byteLength > 2 * 1024 * 1024) {
        throw Errors.payloadTooLarge('Workspace logo must be under 2 MiB');
      }

      const extMap: Record<string, string> = {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
      };
      const ext = extMap[input.mimeType] ?? 'png';
      const orgId = request.orgCtx!.organizationId;
      const fileId = `${orgId}-${Date.now()}.${ext}`;
      await objectStorage.putObject(`org-logos/${fileId}`, data);

      const logoUrl = `/api/v1/org-logos/${fileId}`;
      const db = getDb();
      db.prepare(`UPDATE organizations SET logo_url = ?, updated_at = ? WHERE id = ?`).run(
        logoUrl,
        nowIso(),
        orgId
      );

      writeAuditLog(db, {
        organizationId: orgId,
        actorId: request.authUser!.id,
        action: 'org.logo_updated',
        resourceType: 'organization',
        resourceId: orgId,
        ipAddress: request.ip,
      });

      return ok(reply, { logoUrl }, 201);
    }
  );

  app.get('/api/v1/org-logos/:fileId', async (request, reply) => {
    const { fileId } = request.params as { fileId: string };
    if (!/^[A-Za-z0-9_-]+-\d+\.(png|jpg|webp)$/.test(fileId)) {
      throw Errors.notFound('Workspace logo not found');
    }
    const bytes = await objectStorage.getObject(`org-logos/${fileId}`);
    if (!bytes) throw Errors.notFound('Workspace logo not found');
    const mime = fileId.endsWith('.jpg') ? 'image/jpeg' : fileId.endsWith('.webp') ? 'image/webp' : 'image/png';
    return reply
      .header('Content-Type', mime)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'public, max-age=86400')
      .send(bytes);
  });

  app.get('/api/v1/orgs/members', { preHandler: requirePermission('members:read') }, async (request, reply) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT m.id, m.role, m.created_at, u.id as user_id, u.email, u.name, u.mfa_enabled
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = ?
         ORDER BY m.created_at ASC`
      )
      .all(request.orgCtx!.organizationId) as Array<{
        id: string;
        role: Role;
        created_at: string;
        user_id: string;
        email: string;
        name: string;
        mfa_enabled: number;
      }>;
    return ok(
      reply,
      rows.map((r) => ({
        membershipId: r.id,
        userId: r.user_id,
        email: r.email,
        name: r.name,
        role: r.role,
        mfaEnabled: Boolean(r.mfa_enabled),
        joinedAt: r.created_at,
      }))
    );
  });

  app.patch(
    '/api/v1/orgs/members/:membershipId',
    { preHandler: requirePermission('members:update_role') },
    async (request, reply) => {
      const { membershipId } = request.params as { membershipId: string };
      const { role } = updateMemberRoleSchema.parse(request.body);
      const db = getDb();
      const orgId = request.orgCtx!.organizationId;

      const target = db
        .prepare(`SELECT id, user_id, role FROM memberships WHERE id = ? AND organization_id = ?`)
        .get(membershipId, orgId) as { id: string; user_id: string; role: Role } | undefined;

      if (!target) throw Errors.notFound('Member not found');
      if (!canManageRole(request.orgCtx!.role, target.role) || !canManageRole(request.orgCtx!.role, role)) {
        throw Errors.forbidden('Insufficient role hierarchy to assign this role');
      }

      if (target.role === 'owner' && role !== 'owner') {
        const ownerCount = db
          .prepare(`SELECT COUNT(*) as c FROM memberships WHERE organization_id = ? AND role = 'owner'`)
          .get(orgId) as { c: number };
        if (Number(ownerCount.c) <= 1) {
          throw Errors.conflict('Cannot demote the last owner of the organization');
        }
      }

      db.prepare(`UPDATE memberships SET role = ? WHERE id = ? AND organization_id = ?`).run(
        role,
        membershipId,
        orgId
      );

      writeAuditLog(db, {
        organizationId: orgId,
        actorId: request.authUser!.id,
        action: 'member.role_updated',
        resourceType: 'membership',
        resourceId: membershipId,
        ipAddress: request.ip,
        metadata: { oldRole: target.role, newRole: role },
      });

      return ok(reply, { membershipId, role });
    }
  );

  app.delete(
    '/api/v1/orgs/members/:membershipId',
    { preHandler: requirePermission('members:remove') },
    async (request, reply) => {
      const { membershipId } = request.params as { membershipId: string };
      const db = getDb();
      const orgId = request.orgCtx!.organizationId;

      const target = db
        .prepare(`SELECT id, user_id, role FROM memberships WHERE id = ? AND organization_id = ?`)
        .get(membershipId, orgId) as { id: string; user_id: string; role: Role } | undefined;
      if (!target) throw Errors.notFound('Member not found');
      if (!canManageRole(request.orgCtx!.role, target.role)) {
        throw Errors.forbidden('Cannot remove a member with equal or higher role');
      }
      if (target.role === 'owner') {
        const ownerCount = db
          .prepare(`SELECT COUNT(*) as c FROM memberships WHERE organization_id = ? AND role = 'owner'`)
          .get(orgId) as { c: number };
        if (Number(ownerCount.c) <= 1) {
          throw Errors.conflict('Cannot remove the last owner');
        }
      }

      db.prepare(`DELETE FROM memberships WHERE id = ? AND organization_id = ?`).run(membershipId, orgId);
      writeAuditLog(db, {
        organizationId: orgId,
        actorId: request.authUser!.id,
        action: 'member.removed',
        resourceType: 'membership',
        resourceId: membershipId,
        ipAddress: request.ip,
      });
      return ok(reply, { removed: true });
    }
  );

  app.get('/api/v1/orgs/invitations', { preHandler: requirePermission('members:invite') }, async (request, reply) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT i.id, i.email, i.role, i.status, i.expires_at, i.created_at, u.name as invited_by_name
         FROM invitations i
         LEFT JOIN users u ON u.id = i.invited_by
         WHERE i.organization_id = ?
         ORDER BY i.created_at DESC`
      )
      .all(request.orgCtx!.organizationId) as Array<{
        id: string;
        email: string;
        role: Role;
        status: string;
        expires_at: string;
        created_at: string;
        invited_by_name: string | null;
      }>;
    return ok(
      reply,
      rows.map((r) => ({
        id: r.id,
        email: r.email,
        role: r.role,
        status: r.status,
        expiresAt: r.expires_at,
        createdAt: r.created_at,
        invitedBy: r.invited_by_name ?? 'Team Admin',
      }))
    );
  });

  app.get('/api/v1/orgs/invitations/preview', async (request, reply) => {
    const { token } = request.query as { token?: string };
    if (!token || typeof token !== 'string') {
      throw Errors.validation('Invitation token is required');
    }
    const db = getDb();
    const row = db
      .prepare(
        `SELECT i.id, i.email, i.role, i.status, i.expires_at, o.name as org_name, o.logo_url as org_logo_url, u.name as inviter_name
         FROM invitations i
         JOIN organizations o ON o.id = i.organization_id
         LEFT JOIN users u ON u.id = i.invited_by
         WHERE i.token_hash = ?`
      )
      .get(hashOpaqueToken(token)) as
      | {
          id: string;
          email: string;
          role: Role;
          status: string;
          expires_at: string;
          org_name: string;
          org_logo_url: string;
          inviter_name: string | null;
        }
      | undefined;

    if (!row) {
      throw Errors.notFound('Invitation not found');
    }

    const expired = row.expires_at < nowIso();
    return ok(reply, {
      id: row.id,
      email: row.email,
      role: row.role,
      status: expired && row.status === 'pending' ? 'expired' : row.status,
      expiresAt: row.expires_at,
      orgName: row.org_name,
      orgLogoUrl: row.org_logo_url || '',
      inviterName: row.inviter_name ?? 'Workspace Admin',
    });
  });

  app.post('/api/v1/orgs/invitations', { preHandler: requirePermission('members:invite') }, async (request, reply) => {
    const input = inviteMemberSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    if (!canManageRole(request.orgCtx!.role, input.role)) {
      throw Errors.forbidden('Cannot invite member with this role');
    }

    const existingMember = db
      .prepare(
        `SELECT m.id FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = ? AND LOWER(u.email) = LOWER(?)`
      )
      .get(orgId, input.email);
    if (existingMember) {
      throw Errors.conflict('This user is already a member of the workspace');
    }

    const token = generateOpaqueToken(28);
    const id = newId('inv');
    const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();

    db.prepare(
      `INSERT INTO invitations (id, organization_id, email, role, token_hash, invited_by, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).run(id, orgId, input.email, input.role, hashOpaqueToken(token), request.authUser!.id, expiresAt, nowIso());

    writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'member.invited',
      resourceType: 'invitation',
      resourceId: id,
      ipAddress: request.ip,
      metadata: { email: input.email, role: input.role },
    });

    const orgRow = db.prepare(`SELECT name FROM organizations WHERE id = ?`).get(orgId) as { name: string } | undefined;
    const inviterRow = db.prepare(`SELECT name FROM users WHERE id = ?`).get(request.authUser!.id) as { name: string } | undefined;
    const inviteUrl = `${config.siteUrl}/invite?token=${encodeURIComponent(token)}`;

    const emailResult = await sendTeamInvitationEmail({
      to: input.email,
      orgName: orgRow?.name ?? 'BugSnap Workspace',
      inviterName: inviterRow?.name ?? request.authUser!.email,
      role: input.role,
      inviteUrl,
    });

    return ok(
      reply,
      {
        id,
        email: input.email,
        role: input.role,
        status: 'pending',
        expiresAt,
        inviteUrl,
        emailSent: emailResult.sent,
        emailReason: emailResult.reason,
        ...(config.isProd ? {} : { devOnlyInviteToken: token }),
      },
      201
    );
  });

  app.delete('/api/v1/orgs/invitations/:id', { preHandler: requirePermission('members:invite') }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const r = db
      .prepare(`UPDATE invitations SET status = 'revoked' WHERE id = ? AND organization_id = ?`)
      .run(id, orgId);
    if (r.changes === 0) throw Errors.notFound('Invitation not found');

    writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'member.invitation_revoked',
      resourceType: 'invitation',
      resourceId: id,
      ipAddress: request.ip,
    });
    return ok(reply, { revoked: true });
  });

  app.post('/api/v1/orgs/invitations/accept', { preHandler: requireAuth }, async (request, reply) => {
    const body = request.body as { token?: string };
    if (!body?.token || typeof body.token !== 'string') {
      throw Errors.validation('Invitation token is required');
    }
    const db = getDb();
    const inv = db
      .prepare(`SELECT id, organization_id, email, role, status, expires_at FROM invitations WHERE token_hash = ?`)
      .get(hashOpaqueToken(body.token)) as
      | { id: string; organization_id: string; email: string; role: Role; status: string; expires_at: string }
      | undefined;

    if (!inv || inv.status !== 'pending' || inv.expires_at < nowIso()) {
      throw Errors.validation('Invitation is invalid or expired');
    }
    if (inv.email.toLowerCase() !== request.authUser!.email.toLowerCase()) {
      throw Errors.forbidden('Invitation was issued for a different email address');
    }

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO memberships (id, organization_id, user_id, role, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(organization_id, user_id) DO NOTHING`
      ).run(newId('mem'), inv.organization_id, request.authUser!.id, inv.role, nowIso());
      db.prepare(`UPDATE invitations SET status = 'accepted' WHERE id = ?`).run(inv.id);
      writeAuditLog(db, {
        organizationId: inv.organization_id,
        actorId: request.authUser!.id,
        action: 'member.invitation_accepted',
        resourceType: 'invitation',
        resourceId: inv.id,
        ipAddress: request.ip,
      });
    });

    return ok(reply, { organizationId: inv.organization_id, role: inv.role });
  });

  app.get('/api/v1/orgs/audit-logs', { preHandler: requirePermission('audit:read') }, async (request, reply) => {
    const query = paginationQuerySchema.parse(request.query);
    const { q } = request.query as { q?: string };
    const search = typeof q === 'string' ? q.trim().toLowerCase() : '';
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const offset = (query.page - 1) * query.limit;

    const whereParts = ['a.organization_id = ?'];
    const params: Array<string | number> = [orgId];
    if (search) {
      whereParts.push('(LOWER(a.action) LIKE ? OR LOWER(a.resource_type) LIKE ? OR LOWER(COALESCE(u.name, \'\')) LIKE ? OR LOWER(COALESCE(u.email, \'\')) LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    const whereSql = whereParts.join(' AND ');

    const totalRow = db
      .prepare(
        `SELECT COUNT(*) as total
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE ${whereSql}`
      )
      .get(...params) as { total: number };

    const rows = db
      .prepare(
        `SELECT a.id, a.action, a.resource_type, a.resource_id, a.ip_address, a.metadata_json, a.created_at, u.email as actor_email, u.name as actor_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE ${whereSql}
         ORDER BY a.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, query.limit, offset) as Array<{
        id: string;
        action: string;
        resource_type: string;
        resource_id: string | null;
        ip_address: string | null;
        metadata_json: string;
        created_at: string;
        actor_email: string | null;
        actor_name: string | null;
      }>;

    const total = Number(totalRow.total);
    return ok(reply, {
      items: rows.map((r) => ({
        id: r.id,
        action: r.action,
        resourceType: r.resource_type,
        resourceId: r.resource_id,
        ipAddress: r.ip_address,
        actorEmail: r.actor_email ?? 'system',
        actorName: r.actor_name ?? 'System',
        metadata: JSON.parse(r.metadata_json || '{}'),
        createdAt: r.created_at,
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  });
}
