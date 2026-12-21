import { FastifyInstance } from 'fastify';
import {
  Errors,
  createApiKeySchema,
  createProjectSchema,
  createWebsiteSchema,
  normalizeOrigin,
  updateProjectSchema,
} from '@bugsnap/shared';
import { getDb, nowIso, withTransaction } from '../db/database.js';
import { requirePermission } from '../middleware/auth.js';
import { ok } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/audit.js';
import { generateApiKey, newId } from '../services/crypto.js';

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'project';
}

export async function projectRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/projects', { preHandler: requirePermission('projects:read') }, async (request, reply) => {
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const rows = db
      .prepare(
        `SELECT p.*,
                (SELECT COUNT(*) FROM recordings r WHERE r.project_id = p.id) as recording_count,
                (SELECT COUNT(*) FROM error_events e WHERE e.project_id = p.id) as error_count,
                (SELECT COUNT(*) FROM websites w WHERE w.project_id = p.id) as website_count
         FROM projects p
         WHERE p.organization_id = ?
         ORDER BY p.created_at DESC`
      )
      .all(orgId) as Array<{
        id: string;
        name: string;
        slug: string;
        description: string;
        retention_days: number;
        sampling_rate: number;
        status: string;
        is_demo: number;
        created_at: string;
        updated_at: string;
        recording_count: number;
        error_count: number;
        website_count: number;
      }>;

    return ok(
      reply,
      rows.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        description: p.description,
        retentionDays: p.retention_days,
        samplingRate: p.sampling_rate,
        status: p.status,
        isDemo: Boolean(p.is_demo),
        recordingCount: Number(p.recording_count),
        errorCount: Number(p.error_count),
        websiteCount: Number(p.website_count),
        createdAt: p.created_at,
        updatedAt: p.updated_at,
      }))
    );
  });

  app.get('/api/v1/projects/:projectId', { preHandler: requirePermission('projects:read') }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const project = db
      .prepare(`SELECT * FROM projects WHERE id = ? AND organization_id = ?`)
      .get(projectId, orgId) as
      | {
          id: string;
          name: string;
          slug: string;
          description: string;
          retention_days: number;
          sampling_rate: number;
          status: string;
          is_demo: number;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!project) throw Errors.notFound('Project not found');

    const websites = db
      .prepare(`SELECT id, name, origin, environment, verified, created_at FROM websites WHERE project_id = ? AND organization_id = ? ORDER BY created_at DESC`)
      .all(projectId, orgId) as Array<{
        id: string;
        name: string;
        origin: string;
        environment: string;
        verified: number;
        created_at: string;
      }>;

    const apiKeys = db
      .prepare(
        `SELECT id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at
         FROM api_keys WHERE project_id = ? AND organization_id = ?
         ORDER BY created_at DESC`
      )
      .all(projectId, orgId) as Array<{
        id: string;
        name: string;
        key_prefix: string;
        scopes: string;
        last_used_at: string | null;
        expires_at: string | null;
        revoked_at: string | null;
        created_at: string;
      }>;

    return ok(reply, {
      id: project.id,
      name: project.name,
      slug: project.slug,
      description: project.description,
      retentionDays: project.retention_days,
      samplingRate: project.sampling_rate,
      status: project.status,
      isDemo: Boolean(project.is_demo),
      createdAt: project.created_at,
      updatedAt: project.updated_at,
      websites: websites.map((w) => ({
        id: w.id,
        name: w.name,
        origin: w.origin,
        environment: w.environment,
        verified: Boolean(w.verified),
        createdAt: w.created_at,
      })),
      apiKeys: apiKeys.map((k) => ({
        id: k.id,
        name: k.name,
        keyPrefix: k.key_prefix,
        scopes: k.scopes.split(','),
        lastUsedAt: k.last_used_at,
        expiresAt: k.expires_at,
        revokedAt: k.revoked_at,
        createdAt: k.created_at,
      })),
    });
  });

  app.post('/api/v1/projects', { preHandler: requirePermission('projects:create') }, async (request, reply) => {
    const input = createProjectSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const projectId = newId('prj');
    const baseSlug = input.slug ?? slugify(input.name);
    const taken = db
      .prepare(`SELECT id FROM projects WHERE organization_id = ? AND slug = ?`)
      .get(orgId, baseSlug);
    const slug = taken ? `${baseSlug}-${projectId.slice(-4).toLowerCase()}` : baseSlug;
    const ts = nowIso();
    const generatedKey = generateApiKey('live');

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO projects (id, organization_id, name, slug, description, retention_days, sampling_rate, status, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)`
      ).run(projectId, orgId, input.name, slug, input.description ?? '', input.retentionDays, input.samplingRate, ts, ts);

      if (input.allowedOrigins && input.allowedOrigins.length > 0) {
        const insertSite = db.prepare(
          `INSERT INTO websites (id, organization_id, project_id, name, origin, environment, verified, created_at)
           VALUES (?, ?, ?, ?, ?, 'production', 1, ?)
           ON CONFLICT(project_id, origin) DO NOTHING`
        );
        for (const rawOrigin of input.allowedOrigins) {
          const origin = normalizeOrigin(rawOrigin);
          if (origin) {
            insertSite.run(newId('web'), orgId, projectId, new URL(origin).hostname, origin, ts);
          }
        }
      }

      db.prepare(
        `INSERT INTO api_keys (id, organization_id, project_id, name, key_prefix, key_hash, scopes, created_by, created_at)
         VALUES (?, ?, ?, 'Default Ingestion Key', ?, ?, 'ingest', ?, ?)`
      ).run(newId('key'), orgId, projectId, generatedKey.prefix, generatedKey.hash, request.authUser!.id, ts);

      writeAuditLog(db, {
        organizationId: orgId,
        actorId: request.authUser!.id,
        action: 'project.created',
        resourceType: 'project',
        resourceId: projectId,
        ipAddress: request.ip,
        metadata: { name: input.name },
      });
    });

    return ok(
      reply,
      {
        id: projectId,
        name: input.name,
        slug,
        description: input.description ?? '',
        retentionDays: input.retentionDays,
        samplingRate: input.samplingRate,
        status: 'active',
        isDemo: false,
        initialApiKey: generatedKey.plaintext, // Shown only once on creation
      },
      201
    );
  });

  app.patch('/api/v1/projects/:projectId', { preHandler: requirePermission('projects:update') }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const input = updateProjectSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const existing = db
      .prepare(`SELECT id FROM projects WHERE id = ? AND organization_id = ?`)
      .get(projectId, orgId);
    if (!existing) throw Errors.notFound('Project not found');

    const sets: string[] = [];
    const params: Array<string | number> = [];
    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
    }
    if (input.retentionDays !== undefined) {
      sets.push('retention_days = ?');
      params.push(input.retentionDays);
    }
    if (input.samplingRate !== undefined) {
      sets.push('sampling_rate = ?');
      params.push(input.samplingRate);
    }
    if (input.status !== undefined) {
      sets.push('status = ?');
      params.push(input.status);
    }
    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(nowIso());
      params.push(projectId, orgId);
      db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ? AND organization_id = ?`).run(...params);
    }

    const updated = db
      .prepare(`SELECT * FROM projects WHERE id = ? AND organization_id = ?`)
      .get(projectId, orgId) as Record<string, unknown>;
    return ok(reply, {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      description: updated.description,
      retentionDays: updated.retention_days,
      samplingRate: updated.sampling_rate,
      status: updated.status,
    });
  });

  app.delete('/api/v1/projects/:projectId', { preHandler: requirePermission('projects:delete') }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const res = db.prepare(`DELETE FROM projects WHERE id = ? AND organization_id = ?`).run(projectId, orgId);
    if (res.changes === 0) throw Errors.notFound('Project not found');
    writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'project.deleted',
      resourceType: 'project',
      resourceId: projectId,
      ipAddress: request.ip,
    });
    return ok(reply, { deleted: true });
  });

  app.post('/api/v1/projects/:projectId/websites', { preHandler: requirePermission('projects:update') }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const input = createWebsiteSchema.parse(request.body);
    const origin = normalizeOrigin(input.origin);
    if (!origin) throw Errors.validation('Website origin must be a valid http or https URL');

    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const project = db.prepare(`SELECT id FROM projects WHERE id = ? AND organization_id = ?`).get(projectId, orgId);
    if (!project) throw Errors.notFound('Project not found');

    const id = newId('web');
    const ts = nowIso();
    try {
      db.prepare(
        `INSERT INTO websites (id, organization_id, project_id, name, origin, environment, verified, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(id, orgId, projectId, input.name, origin, input.environment, ts);
    } catch {
      throw Errors.conflict('This origin is already registered for the project');
    }

    writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'website.added',
      resourceType: 'website',
      resourceId: id,
      ipAddress: request.ip,
      metadata: { origin, environment: input.environment },
    });

    return ok(reply, { id, name: input.name, origin, environment: input.environment, verified: true, createdAt: ts }, 201);
  });

  app.delete('/api/v1/projects/:projectId/websites/:websiteId', { preHandler: requirePermission('projects:update') }, async (request, reply) => {
    const { projectId, websiteId } = request.params as { projectId: string; websiteId: string };
    const db = getDb();
    const r = db
      .prepare(`DELETE FROM websites WHERE id = ? AND project_id = ? AND organization_id = ?`)
      .run(websiteId, projectId, request.orgCtx!.organizationId);
    if (r.changes === 0) throw Errors.notFound('Website not found');
    return ok(reply, { deleted: true });
  });

  app.post('/api/v1/projects/:projectId/api-keys', { preHandler: requirePermission('apikeys:manage') }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const input = createApiKeySchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const project = db.prepare(`SELECT id FROM projects WHERE id = ? AND organization_id = ?`).get(projectId, orgId);
    if (!project) throw Errors.notFound('Project not found');

    const generated = generateApiKey('live');
    const id = newId('key');
    const ts = nowIso();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 86400_000).toISOString()
      : null;

    db.prepare(
      `INSERT INTO api_keys (id, organization_id, project_id, name, key_prefix, key_hash, scopes, expires_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, orgId, projectId, input.name, generated.prefix, generated.hash, input.scopes.join(','), expiresAt, request.authUser!.id, ts);

    writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'apikey.created',
      resourceType: 'api_key',
      resourceId: id,
      ipAddress: request.ip,
      metadata: { name: input.name, prefix: generated.prefix },
    });

    return ok(
      reply,
      {
        id,
        name: input.name,
        keyPrefix: generated.prefix,
        secretKey: generated.plaintext, // Displayed once
        scopes: input.scopes,
        expiresAt,
        createdAt: ts,
      },
      201
    );
  });

  app.delete('/api/v1/projects/:projectId/api-keys/:keyId', { preHandler: requirePermission('apikeys:manage') }, async (request, reply) => {
    const { projectId, keyId } = request.params as { projectId: string; keyId: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const r = db
      .prepare(`UPDATE api_keys SET revoked_at = ? WHERE id = ? AND project_id = ? AND organization_id = ?`)
      .run(nowIso(), keyId, projectId, orgId);
    if (r.changes === 0) throw Errors.notFound('API key not found');
    writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'apikey.revoked',
      resourceType: 'api_key',
      resourceId: keyId,
      ipAddress: request.ip,
    });
    return ok(reply, { revoked: true });
  });
}
