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
import { getDb, nowIso } from '../db/database.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { ok } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/audit.js';
import { generateOpaqueToken, hashOpaqueToken, newId } from '../services/crypto.js';
import { sendTeamInvitationEmail } from '../services/email.js';
import { objectStorage } from '../services/storage.js';

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'org';
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function orgRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/orgs', { preHandler: requireAuth }, async (request, reply) => {
    const db = getDb();
    const memberships = (await db
      .collection('memberships')
      .find({ user_id: request.authUser!.id })
      .sort({ created_at: 1 })
      .toArray()) as Array<{ organization_id: string; role: Role }>;

    const orgIds = memberships.map((m) => m.organization_id);
    const orgs =
      orgIds.length > 0
        ? ((await db
            .collection('organizations')
            .find({ id: { $in: orgIds } })
            .toArray()) as Array<{ id: string; name: string; slug: string; logo_url: string; is_demo: number; created_at: string }>)
        : [];
    const orgMap = new Map(orgs.map((o) => [o.id, o]));

    return ok(
      reply,
      memberships
        .map((m) => {
          const o = orgMap.get(m.organization_id);
          if (!o) return null;
          return {
            id: o.id,
            name: o.name,
            slug: o.slug,
            logoUrl: o.logo_url || '',
            role: m.role,
            isDemo: Boolean(o.is_demo),
            createdAt: o.created_at,
          };
        })
        .filter(Boolean)
    );
  });

  app.post('/api/v1/orgs', { preHandler: requireAuth }, async (request, reply) => {
    const input = createOrgSchema.parse(request.body);
    const db = getDb();
    const orgId = newId('org');
    const baseSlug = input.slug ?? slugify(input.name);
    const taken = await db.collection('organizations').findOne({ slug: baseSlug });
    const slug = taken ? `${baseSlug}-${orgId.slice(-4).toLowerCase()}` : baseSlug;
    const logoUrl = input.logoUrl ?? '';
    const ts = nowIso();

    await db.collection('organizations').insertOne({
      id: orgId,
      name: input.name,
      slug,
      logo_url: logoUrl,
      is_demo: 0,
      created_at: ts,
      updated_at: ts,
    });
    await db.collection('memberships').insertOne({
      id: newId('mem'),
      organization_id: orgId,
      user_id: request.authUser!.id,
      role: 'owner',
      created_at: ts,
    });
    await writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'org.created',
      resourceType: 'organization',
      resourceId: orgId,
      ipAddress: request.ip,
      metadata: { name: input.name },
    });

    return ok(reply, { id: orgId, name: input.name, slug, logoUrl, role: 'owner', isDemo: false }, 201);
  });

  app.patch('/api/v1/orgs/current', { preHandler: requirePermission('org:update') }, async (request, reply) => {
    const input = updateOrgSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const updateFields: Record<string, unknown> = {};

    if (input.name !== undefined) updateFields.name = input.name;
    if (input.logoUrl !== undefined) updateFields.logo_url = input.logoUrl;

    if (Object.keys(updateFields).length > 0) {
      updateFields.updated_at = nowIso();
      await db.collection('organizations').updateOne({ id: orgId }, { $set: updateFields });

      await writeAuditLog(db, {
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

    const row = (await db.collection('organizations').findOne({ id: orgId })) as {
      id: string;
      name: string;
      slug: string;
      logo_url: string;
      is_demo: number;
      created_at: string;
    };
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
      await db.collection('organizations').updateOne({ id: orgId }, { $set: { logo_url: logoUrl, updated_at: nowIso() } });

      await writeAuditLog(db, {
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
    const mems = (await db
      .collection('memberships')
      .find({ organization_id: request.orgCtx!.organizationId })
      .sort({ created_at: 1 })
      .toArray()) as Array<{ id: string; user_id: string; role: Role; created_at: string }>;

    const userIds = mems.map((m) => m.user_id);
    const users =
      userIds.length > 0
        ? ((await db
            .collection('users')
            .find({ id: { $in: userIds } })
            .toArray()) as Array<{ id: string; email: string; name: string; mfa_enabled: number | boolean }>)
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    return ok(
      reply,
      mems
        .map((m) => {
          const u = userMap.get(m.user_id);
          if (!u) return null;
          return {
            membershipId: m.id,
            userId: u.id,
            email: u.email,
            name: u.name,
            role: m.role,
            mfaEnabled: Boolean(u.mfa_enabled),
            joinedAt: m.created_at,
          };
        })
        .filter(Boolean)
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

      const target = (await db.collection('memberships').findOne({
        id: membershipId,
        organization_id: orgId,
      })) as { id: string; user_id: string; role: Role } | null;

      if (!target) throw Errors.notFound('Member not found');
      if (!canManageRole(request.orgCtx!.role, target.role) || !canManageRole(request.orgCtx!.role, role)) {
        throw Errors.forbidden('Insufficient role hierarchy to assign this role');
      }

      if (target.role === 'owner' && role !== 'owner') {
        const ownerCount = await db.collection('memberships').countDocuments({
          organization_id: orgId,
          role: 'owner',
        });
        if (ownerCount <= 1) {
          throw Errors.conflict('Cannot demote the last owner of the organization');
        }
      }

      await db.collection('memberships').updateOne(
        { id: membershipId, organization_id: orgId },
        { $set: { role } }
      );

      await writeAuditLog(db, {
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

      const target = (await db.collection('memberships').findOne({
        id: membershipId,
        organization_id: orgId,
      })) as { id: string; user_id: string; role: Role } | null;
      if (!target) throw Errors.notFound('Member not found');
      if (!canManageRole(request.orgCtx!.role, target.role)) {
        throw Errors.forbidden('Cannot remove a member with equal or higher role');
      }
      if (target.role === 'owner') {
        const ownerCount = await db.collection('memberships').countDocuments({
          organization_id: orgId,
          role: 'owner',
        });
        if (ownerCount <= 1) {
          throw Errors.conflict('Cannot remove the last owner');
        }
      }

      await db.collection('memberships').deleteOne({ id: membershipId, organization_id: orgId });
      await writeAuditLog(db, {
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
    const rows = (await db
      .collection('invitations')
      .find({ organization_id: request.orgCtx!.organizationId })
      .sort({ created_at: -1 })
      .toArray()) as Array<{
      id: string;
      email: string;
      role: Role;
      status: string;
      expires_at: string;
      created_at: string;
      invited_by: string;
    }>;

    const inviterIds = Array.from(new Set(rows.map((r) => r.invited_by).filter(Boolean)));
    const inviters =
      inviterIds.length > 0
        ? ((await db
            .collection('users')
            .find({ id: { $in: inviterIds } })
            .toArray()) as Array<{ id: string; name: string }>)
        : [];
    const inviterMap = new Map(inviters.map((u) => [u.id, u.name]));

    return ok(
      reply,
      rows.map((r) => ({
        id: r.id,
        email: r.email,
        role: r.role,
        status: r.status,
        expiresAt: r.expires_at,
        createdAt: r.created_at,
        invitedBy: inviterMap.get(r.invited_by) ?? 'Team Admin',
      }))
    );
  });

  app.get('/api/v1/orgs/invitations/preview', async (request, reply) => {
    const { token } = request.query as { token?: string };
    if (!token || typeof token !== 'string') {
      throw Errors.validation('Invitation token is required');
    }
    const db = getDb();
    const row = (await db.collection('invitations').findOne({
      token_hash: hashOpaqueToken(token),
    })) as {
      id: string;
      organization_id: string;
      email: string;
      role: Role;
      status: string;
      expires_at: string;
      invited_by: string;
    } | null;

    if (!row) {
      throw Errors.notFound('Invitation not found');
    }

    const [org, inviter] = await Promise.all([
      db.collection('organizations').findOne({ id: row.organization_id }) as Promise<{
        name: string;
        logo_url: string;
      } | null>,
      db.collection('users').findOne({ id: row.invited_by }) as Promise<{ name: string } | null>,
    ]);

    const expired = row.expires_at < nowIso();
    return ok(reply, {
      id: row.id,
      email: row.email,
      role: row.role,
      status: expired && row.status === 'pending' ? 'expired' : row.status,
      expiresAt: row.expires_at,
      orgName: org?.name ?? 'BugSnap Workspace',
      orgLogoUrl: org?.logo_url || '',
      inviterName: inviter?.name ?? 'Workspace Admin',
    });
  });

  app.post('/api/v1/orgs/invitations', { preHandler: requirePermission('members:invite') }, async (request, reply) => {
    const input = inviteMemberSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    if (!canManageRole(request.orgCtx!.role, input.role)) {
      throw Errors.forbidden('Cannot invite member with this role');
    }

    const existingUser = (await db.collection('users').findOne({
      email: input.email.toLowerCase().trim(),
    })) as { id: string } | null;
    if (existingUser) {
      const existingMember = await db.collection('memberships').findOne({
        organization_id: orgId,
        user_id: existingUser.id,
      });
      if (existingMember) {
        throw Errors.conflict('This user is already a member of the workspace');
      }
    }

    const token = generateOpaqueToken(28);
    const id = newId('inv');
    const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();

    await db.collection('invitations').insertOne({
      id,
      organization_id: orgId,
      email: input.email,
      role: input.role,
      token_hash: hashOpaqueToken(token),
      invited_by: request.authUser!.id,
      status: 'pending',
      expires_at: expiresAt,
      created_at: nowIso(),
    });

    await writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'member.invited',
      resourceType: 'invitation',
      resourceId: id,
      ipAddress: request.ip,
      metadata: { email: input.email, role: input.role },
    });

    const [orgRow, inviterRow] = await Promise.all([
      db.collection('organizations').findOne({ id: orgId }) as Promise<{ name: string } | null>,
      db.collection('users').findOne({ id: request.authUser!.id }) as Promise<{ name: string } | null>,
    ]);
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
    const r = await db.collection('invitations').updateOne(
      { id, organization_id: orgId },
      { $set: { status: 'revoked' } }
    );
    if (r.matchedCount === 0) throw Errors.notFound('Invitation not found');

    await writeAuditLog(db, {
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
    const inv = (await db.collection('invitations').findOne({
      token_hash: hashOpaqueToken(body.token),
    })) as {
      id: string;
      organization_id: string;
      email: string;
      role: Role;
      status: string;
      expires_at: string;
    } | null;

    if (!inv || inv.status !== 'pending' || inv.expires_at < nowIso()) {
      throw Errors.validation('Invitation is invalid or expired');
    }
    if (inv.email.toLowerCase() !== request.authUser!.email.toLowerCase()) {
      throw Errors.forbidden('Invitation was issued for a different email address');
    }

    await db.collection('memberships').updateOne(
      { organization_id: inv.organization_id, user_id: request.authUser!.id },
      {
        $setOnInsert: {
          id: newId('mem'),
          organization_id: inv.organization_id,
          user_id: request.authUser!.id,
          role: inv.role,
          created_at: nowIso(),
        },
      },
      { upsert: true }
    );
    await db.collection('invitations').updateOne({ id: inv.id }, { $set: { status: 'accepted' } });
    await writeAuditLog(db, {
      organizationId: inv.organization_id,
      actorId: request.authUser!.id,
      action: 'member.invitation_accepted',
      resourceType: 'invitation',
      resourceId: inv.id,
      ipAddress: request.ip,
    });

    return ok(reply, { organizationId: inv.organization_id, role: inv.role });
  });

  app.get('/api/v1/orgs/audit-logs', { preHandler: requirePermission('audit:read') }, async (request, reply) => {
    const query = paginationQuerySchema.parse(request.query);
    const { q } = request.query as { q?: string };
    const search = typeof q === 'string' ? q.trim() : '';
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const offset = (query.page - 1) * query.limit;

    const filter: Record<string, unknown> = { organization_id: orgId };
    if (search) {
      const re = new RegExp(escapeRegex(search), 'i');
      const matchingUsers = (await db
        .collection('users')
        .find({ $or: [{ name: { $regex: re } }, { email: { $regex: re } }] })
        .toArray()) as Array<{ id: string }>;
      const matchingIds = matchingUsers.map((u) => u.id);
      filter.$or = [
        { action: { $regex: re } },
        { resource_type: { $regex: re } },
        ...(matchingIds.length > 0 ? [{ actor_id: { $in: matchingIds } }] : []),
      ];
    }

    const [total, rows] = await Promise.all([
      db.collection('audit_logs').countDocuments(filter),
      db
        .collection('audit_logs')
        .find(filter)
        .sort({ created_at: -1 })
        .skip(offset)
        .limit(query.limit)
        .toArray() as Promise<Array<Record<string, unknown>>>,
    ]);

    const actorIds = Array.from(
      new Set(rows.map((r) => r.actor_id).filter((v): v is string => typeof v === 'string'))
    );
    const actors =
      actorIds.length > 0
        ? ((await db
            .collection('users')
            .find({ id: { $in: actorIds } })
            .toArray()) as Array<{ id: string; name: string; email: string }>)
        : [];
    const actorMap = new Map(actors.map((u) => [u.id, u]));

    return ok(reply, {
      items: rows.map((r) => {
        const actor = r.actor_id ? actorMap.get(String(r.actor_id)) : undefined;
        return {
          id: r.id,
          action: r.action,
          resourceType: r.resource_type,
          resourceId: r.resource_id,
          ipAddress: r.ip_address,
          actorEmail: actor?.email ?? 'system',
          actorName: actor?.name ?? 'System',
          metadata: JSON.parse(String(r.metadata_json || '{}')),
          createdAt: r.created_at,
        };
      }),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  });
}
