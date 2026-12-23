import { FastifyInstance } from 'fastify';
import {
  Errors,
  createApiKeySchema,
  createProjectSchema,
  createWebsiteSchema,
  normalizeOrigin,
  updateProjectSchema,
} from '@bugsnap/shared';
import { getDb, nowIso } from '../db/database.js';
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
    const projects = (await db
      .collection('projects')
      .find({ organization_id: orgId })
      .sort({ created_at: -1 })
      .toArray()) as Array<{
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
    }>;

    const results = await Promise.all(
      projects.map(async (p) => {
        const [recordingCount, errorCount, websiteCount] = await Promise.all([
          db.collection('recordings').countDocuments({ project_id: p.id }),
          db.collection('error_events').countDocuments({ project_id: p.id }),
          db.collection('websites').countDocuments({ project_id: p.id }),
        ]);
        return {
          id: p.id,
          name: p.name,
          slug: p.slug,
          description: p.description,
          retentionDays: p.retention_days,
          samplingRate: p.sampling_rate,
          status: p.status,
          isDemo: Boolean(p.is_demo),
          recordingCount,
          errorCount,
          websiteCount,
          createdAt: p.created_at,
          updatedAt: p.updated_at,
        };
      })
    );

    return ok(reply, results);
  });

  app.get('/api/v1/projects/:projectId', { preHandler: requirePermission('projects:read') }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const project = (await db.collection('projects').findOne({
      id: projectId,
      organization_id: orgId,
    })) as {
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
    } | null;

    if (!project) throw Errors.notFound('Project not found');

    const [websites, apiKeys] = await Promise.all([
      db
        .collection('websites')
        .find({ project_id: projectId, organization_id: orgId })
        .sort({ created_at: -1 })
        .toArray() as Promise<
        Array<{ id: string; name: string; origin: string; environment: string; verified: number; created_at: string }>
      >,
      db
        .collection('api_keys')
        .find({ project_id: projectId, organization_id: orgId })
        .sort({ created_at: -1 })
        .toArray() as Promise<
        Array<{
          id: string;
          name: string;
          key_prefix: string;
          scopes: string;
          last_used_at: string | null;
          expires_at: string | null;
          revoked_at: string | null;
          created_at: string;
        }>
      >,
    ]);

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
    const taken = await db.collection('projects').findOne({ organization_id: orgId, slug: baseSlug });
    const slug = taken ? `${baseSlug}-${projectId.slice(-4).toLowerCase()}` : baseSlug;
    const ts = nowIso();
    const generatedKey = generateApiKey('live');

    await db.collection('projects').insertOne({
      id: projectId,
      organization_id: orgId,
      name: input.name,
      slug,
      description: input.description ?? '',
      retention_days: input.retentionDays,
      sampling_rate: input.samplingRate,
      status: 'active',
      is_demo: 0,
      created_at: ts,
      updated_at: ts,
    });

    if (input.allowedOrigins && input.allowedOrigins.length > 0) {
      for (const rawOrigin of input.allowedOrigins) {
        const origin = normalizeOrigin(rawOrigin);
        if (origin) {
          await db.collection('websites').updateOne(
            { project_id: projectId, origin },
            {
              $setOnInsert: {
                id: newId('web'),
                organization_id: orgId,
                project_id: projectId,
                name: new URL(origin).hostname,
                origin,
                environment: 'production',
                verified: 1,
                created_at: ts,
              },
            },
            { upsert: true }
          );
        }
      }
    }

    await db.collection('api_keys').insertOne({
      id: newId('key'),
      organization_id: orgId,
      project_id: projectId,
      name: 'Default Ingestion Key',
      key_prefix: generatedKey.prefix,
      key_hash: generatedKey.hash,
      scopes: 'ingest',
      last_used_at: null,
      expires_at: null,
      revoked_at: null,
      created_by: request.authUser!.id,
      created_at: ts,
    });

    await writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'project.created',
      resourceType: 'project',
      resourceId: projectId,
      ipAddress: request.ip,
      metadata: { name: input.name },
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
        initialApiKey: generatedKey.plaintext,
      },
      201
    );
  });

  app.patch('/api/v1/projects/:projectId', { preHandler: requirePermission('projects:update') }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const input = updateProjectSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const existing = await db.collection('projects').findOne({ id: projectId, organization_id: orgId });
    if (!existing) throw Errors.notFound('Project not found');

    const updateFields: Record<string, unknown> = {};
    if (input.name !== undefined) updateFields.name = input.name;
    if (input.description !== undefined) updateFields.description = input.description;
    if (input.retentionDays !== undefined) updateFields.retention_days = input.retentionDays;
    if (input.samplingRate !== undefined) updateFields.sampling_rate = input.samplingRate;
    if (input.status !== undefined) updateFields.status = input.status;

    if (Object.keys(updateFields).length > 0) {
      updateFields.updated_at = nowIso();
      await db.collection('projects').updateOne(
        { id: projectId, organization_id: orgId },
        { $set: updateFields }
      );
    }

    const updated = (await db
      .collection('projects')
      .findOne({ id: projectId, organization_id: orgId })) as Record<string, unknown>;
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
    const res = await db.collection('projects').deleteOne({ id: projectId, organization_id: orgId });
    if (res.deletedCount === 0) throw Errors.notFound('Project not found');

    await Promise.all([
      db.collection('websites').deleteMany({ project_id: projectId, organization_id: orgId }),
      db.collection('api_keys').deleteMany({ project_id: projectId, organization_id: orgId }),
    ]);

    await writeAuditLog(db, {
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
    const project = await db.collection('projects').findOne({ id: projectId, organization_id: orgId });
    if (!project) throw Errors.notFound('Project not found');

    const id = newId('web');
    const ts = nowIso();
    try {
      await db.collection('websites').insertOne({
        id,
        organization_id: orgId,
        project_id: projectId,
        name: input.name,
        origin,
        environment: input.environment,
        verified: 1,
        created_at: ts,
      });
    } catch {
      throw Errors.conflict('This origin is already registered for the project');
    }

    await writeAuditLog(db, {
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
    const r = await db.collection('websites').deleteOne({
      id: websiteId,
      project_id: projectId,
      organization_id: request.orgCtx!.organizationId,
    });
    if (r.deletedCount === 0) throw Errors.notFound('Website not found');
    return ok(reply, { deleted: true });
  });

  app.post('/api/v1/projects/:projectId/api-keys', { preHandler: requirePermission('apikeys:manage') }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const input = createApiKeySchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const project = await db.collection('projects').findOne({ id: projectId, organization_id: orgId });
    if (!project) throw Errors.notFound('Project not found');

    const generated = generateApiKey('live');
    const id = newId('key');
    const ts = nowIso();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 86400_000).toISOString()
      : null;

    await db.collection('api_keys').insertOne({
      id,
      organization_id: orgId,
      project_id: projectId,
      name: input.name,
      key_prefix: generated.prefix,
      key_hash: generated.hash,
      scopes: input.scopes.join(','),
      last_used_at: null,
      expires_at: expiresAt,
      revoked_at: null,
      created_by: request.authUser!.id,
      created_at: ts,
    });

    await writeAuditLog(db, {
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
        secretKey: generated.plaintext,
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
    const r = await db.collection('api_keys').updateOne(
      { id: keyId, project_id: projectId, organization_id: orgId },
      { $set: { revoked_at: nowIso() } }
    );
    if (r.matchedCount === 0) throw Errors.notFound('API key not found');
    await writeAuditLog(db, {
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
