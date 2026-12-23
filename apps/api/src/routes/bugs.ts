import { FastifyInstance } from 'fastify';
import {
  Errors,
  LIMITS,
  bugsQuerySchema,
  createBugReportSchema,
  createCommentSchema,
  updateBugReportSchema,
} from '@bugsnap/shared';
import { z } from 'zod';
import { getDb, nowIso } from '../db/database.js';
import { requirePermission } from '../middleware/auth.js';
import { ok } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/audit.js';
import { newId, signDownloadToken, verifyDownloadToken } from '../services/crypto.js';
import { objectStorage } from '../services/storage.js';
import { broadcastOrgEvent } from '../ws.js';

const uploadAttachmentSchema = z.object({
  filename: z.string().min(1).max(120).regex(/^[A-Za-z0-9._ -]+$/),
  mimeType: z.enum(LIMITS.ALLOWED_ATTACHMENT_MIMES),
  contentBase64: z.string().min(4).max(8 * 1024 * 1024),
}).strict();

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function bugRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/bugs', { preHandler: requirePermission('bugs:read') }, async (request, reply) => {
    const query = bugsQuerySchema.parse(request.query);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const filter: Record<string, unknown> = { organization_id: orgId };
    if (query.projectId) filter.project_id = query.projectId;
    if (query.status) filter.status = query.status;
    if (query.severity) filter.severity = query.severity;
    if (query.assigneeId) filter.assignee_id = query.assigneeId;
    if (query.search) {
      const re = new RegExp(escapeRegex(query.search), 'i');
      filter.$or = [{ title: { $regex: re } }, { description: { $regex: re } }];
    }

    const offset = (query.page - 1) * query.limit;
    const [total, rows, projects] = await Promise.all([
      db.collection('bug_reports').countDocuments(filter),
      db
        .collection('bug_reports')
        .find(filter)
        .sort({ created_at: -1 })
        .skip(offset)
        .limit(query.limit)
        .toArray() as Promise<Array<Record<string, unknown>>>,
      db.collection('projects').find({ organization_id: orgId }).toArray() as Promise<Array<{ id: string; name: string }>>,
    ]);

    const projectMap = new Map(projects.map((p) => [p.id, p.name]));
    const userIds = Array.from(
      new Set(
        rows
          .flatMap((b) => [b.reporter_id, b.assignee_id])
          .filter((v): v is string => typeof v === 'string')
      )
    );
    const users =
      userIds.length > 0
        ? ((await db
            .collection('users')
            .find({ id: { $in: userIds } })
            .toArray()) as Array<{ id: string; name: string }>)
        : [];
    const userMap = new Map(users.map((u) => [u.id, u.name]));

    const items = await Promise.all(
      rows.map(async (b) => {
        const [commentCount, attachmentCount] = await Promise.all([
          db.collection('comments').countDocuments({ bug_report_id: String(b.id) }),
          db.collection('attachments').countDocuments({ bug_report_id: String(b.id) }),
        ]);
        return {
          id: b.id,
          projectId: b.project_id,
          projectName: projectMap.get(String(b.project_id)) ?? 'Project',
          recordingId: b.recording_id,
          title: b.title,
          description: b.description,
          severity: b.severity,
          status: b.status,
          reproductionSteps: b.reproduction_steps,
          expectedBehavior: b.expected_behavior,
          actualBehavior: b.actual_behavior,
          errorTimestampMs: b.error_timestamp_ms ? Number(b.error_timestamp_ms) : null,
          reporterName: b.reporter_id ? userMap.get(String(b.reporter_id)) ?? 'Unknown' : 'Unknown',
          assigneeId: b.assignee_id,
          assigneeName: b.assignee_id ? userMap.get(String(b.assignee_id)) ?? null : null,
          commentCount,
          attachmentCount,
          tags: JSON.parse(String(b.tags_json || '[]')),
          isDemo: Boolean(b.is_demo),
          createdAt: b.created_at,
          updatedAt: b.updated_at,
        };
      })
    );

    return ok(reply, {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  });

  app.get('/api/v1/bugs/:bugId', { preHandler: requirePermission('bugs:read') }, async (request, reply) => {
    const { bugId } = request.params as { bugId: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const b = (await db.collection('bug_reports').findOne({
      id: bugId,
      organization_id: orgId,
    })) as Record<string, unknown> | null;

    if (!b) throw Errors.notFound('Bug report not found');

    const [project, comments, attachments] = await Promise.all([
      db.collection('projects').findOne({ id: String(b.project_id) }) as Promise<{ name: string } | null>,
      db
        .collection('comments')
        .find({ bug_report_id: bugId, organization_id: orgId })
        .sort({ created_at: 1 })
        .toArray() as Promise<Array<Record<string, unknown>>>,
      db
        .collection('attachments')
        .find({ bug_report_id: bugId, organization_id: orgId })
        .sort({ created_at: -1 })
        .toArray() as Promise<
        Array<{ id: string; filename: string; mime_type: string; byte_size: number; created_at: string }>
      >,
    ]);

    const userIds = Array.from(
      new Set(
        [b.reporter_id, b.assignee_id, ...comments.map((c) => c.author_id)].filter(
          (v): v is string => typeof v === 'string'
        )
      )
    );
    const users =
      userIds.length > 0
        ? ((await db
            .collection('users')
            .find({ id: { $in: userIds } })
            .toArray()) as Array<{ id: string; name: string; email: string }>)
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    return ok(reply, {
      id: b.id,
      projectId: b.project_id,
      projectName: project?.name ?? 'Project',
      recordingId: b.recording_id,
      title: b.title,
      description: b.description,
      severity: b.severity,
      status: b.status,
      reproductionSteps: b.reproduction_steps,
      expectedBehavior: b.expected_behavior,
      actualBehavior: b.actual_behavior,
      errorTimestampMs: b.error_timestamp_ms ? Number(b.error_timestamp_ms) : null,
      reporterName: b.reporter_id ? userMap.get(String(b.reporter_id))?.name ?? 'Unknown' : 'Unknown',
      assigneeId: b.assignee_id,
      assigneeName: b.assignee_id ? userMap.get(String(b.assignee_id))?.name ?? null : null,
      tags: JSON.parse(String(b.tags_json || '[]')),
      isDemo: Boolean(b.is_demo),
      createdAt: b.created_at,
      updatedAt: b.updated_at,
      comments: comments.map((c) => {
        const author = c.author_id ? userMap.get(String(c.author_id)) : undefined;
        return {
          id: c.id,
          body: c.body,
          authorId: c.author_id,
          authorName: author?.name ?? 'Unknown',
          authorEmail: author?.email ?? '',
          createdAt: c.created_at,
        };
      }),
      attachments: attachments.map((a) => {
        const signed = signDownloadToken({ attachmentId: a.id, orgId, ttlSeconds: 300 });
        return {
          id: a.id,
          filename: a.filename,
          mimeType: a.mime_type,
          byteSize: a.byte_size,
          createdAt: a.created_at,
          downloadUrl: `/api/v1/attachments/${a.id}/download?token=${encodeURIComponent(signed.token)}`,
          expiresAt: signed.expiresAt,
        };
      }),
    });
  });

  app.post('/api/v1/bugs', { preHandler: requirePermission('bugs:create') }, async (request, reply) => {
    const input = createBugReportSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const project = await db.collection('projects').findOne({ id: input.projectId, organization_id: orgId });
    if (!project) throw Errors.notFound('Project not found in your organization');

    if (input.recordingId) {
      const rec = await db.collection('recordings').findOne({ id: input.recordingId, organization_id: orgId });
      if (!rec) throw Errors.notFound('Linked recording not found in your organization');
    }

    if (input.assigneeId) {
      const member = await db.collection('memberships').findOne({ user_id: input.assigneeId, organization_id: orgId });
      if (!member) throw Errors.validation('Assignee must be a member of your organization');
    }

    const id = newId('bug');
    const ts = nowIso();
    await db.collection('bug_reports').insertOne({
      id,
      organization_id: orgId,
      project_id: input.projectId,
      recording_id: input.recordingId ?? null,
      reporter_id: request.authUser!.id,
      assignee_id: input.assigneeId ?? null,
      title: input.title,
      description: input.description,
      severity: input.severity,
      status: 'open',
      reproduction_steps: input.reproductionSteps,
      expected_behavior: input.expectedBehavior,
      actual_behavior: input.actualBehavior,
      error_timestamp_ms: input.errorTimestampMs ?? null,
      tags_json: JSON.stringify(input.tags ?? []),
      is_demo: 0,
      created_at: ts,
      updated_at: ts,
    });

    await writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'bug.created',
      resourceType: 'bug_report',
      resourceId: id,
      ipAddress: request.ip,
      metadata: { severity: input.severity },
    });

    broadcastOrgEvent(orgId, {
      type: 'bug:created',
      bugId: id,
      severity: input.severity,
      timestamp: Date.now(),
    });

    return ok(reply, { id, title: input.title, severity: input.severity, status: 'open', createdAt: ts }, 201);
  });

  app.patch('/api/v1/bugs/:bugId', { preHandler: requirePermission('bugs:update') }, async (request, reply) => {
    const { bugId } = request.params as { bugId: string };
    const input = updateBugReportSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const existing = await db.collection('bug_reports').findOne({ id: bugId, organization_id: orgId });
    if (!existing) throw Errors.notFound('Bug report not found');

    if (input.assigneeId) {
      const member = await db.collection('memberships').findOne({ user_id: input.assigneeId, organization_id: orgId });
      if (!member) throw Errors.validation('Assignee must be a member of your organization');
    }

    const updateFields: Record<string, unknown> = {};
    if (input.title !== undefined) updateFields.title = input.title;
    if (input.description !== undefined) updateFields.description = input.description;
    if (input.severity !== undefined) updateFields.severity = input.severity;
    if (input.status !== undefined) updateFields.status = input.status;
    if (input.reproductionSteps !== undefined) updateFields.reproduction_steps = input.reproductionSteps;
    if (input.expectedBehavior !== undefined) updateFields.expected_behavior = input.expectedBehavior;
    if (input.actualBehavior !== undefined) updateFields.actual_behavior = input.actualBehavior;
    if (input.assigneeId !== undefined) updateFields.assignee_id = input.assigneeId;
    if (input.tags !== undefined) updateFields.tags_json = JSON.stringify(input.tags);

    if (Object.keys(updateFields).length > 0) {
      updateFields.updated_at = nowIso();
      await db.collection('bug_reports').updateOne({ id: bugId, organization_id: orgId }, { $set: updateFields });
    }

    await writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'bug.updated',
      resourceType: 'bug_report',
      resourceId: bugId,
      ipAddress: request.ip,
      metadata: { status: input.status, severity: input.severity },
    });

    return ok(reply, { id: bugId, updated: true });
  });

  app.delete('/api/v1/bugs/:bugId', { preHandler: requirePermission('bugs:delete') }, async (request, reply) => {
    const { bugId } = request.params as { bugId: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;
    const atts = (await db
      .collection('attachments')
      .find({ bug_report_id: bugId, organization_id: orgId })
      .toArray()) as Array<{ object_key: string }>;

    const r = await db.collection('bug_reports').deleteOne({ id: bugId, organization_id: orgId });
    if (r.deletedCount === 0) throw Errors.notFound('Bug report not found');

    await Promise.all([
      db.collection('attachments').deleteMany({ bug_report_id: bugId, organization_id: orgId }),
      db.collection('comments').deleteMany({ bug_report_id: bugId, organization_id: orgId }),
    ]);

    for (const a of atts) {
      await objectStorage.deleteObject(a.object_key);
    }
    return ok(reply, { deleted: true });
  });

  app.post('/api/v1/bugs/:bugId/comments', { preHandler: requirePermission('comments:create') }, async (request, reply) => {
    const { bugId } = request.params as { bugId: string };
    const { body } = createCommentSchema.parse(request.body);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const bug = await db.collection('bug_reports').findOne({ id: bugId, organization_id: orgId });
    if (!bug) throw Errors.notFound('Bug report not found');

    const id = newId('cmt');
    const ts = nowIso();
    await db.collection('comments').insertOne({
      id,
      organization_id: orgId,
      bug_report_id: bugId,
      author_id: request.authUser!.id,
      body,
      created_at: ts,
    });

    return ok(
      reply,
      {
        id,
        body,
        authorId: request.authUser!.id,
        authorName: request.authUser!.name,
        authorEmail: request.authUser!.email,
        createdAt: ts,
      },
      201
    );
  });

  app.post(
    '/api/v1/bugs/:bugId/attachments',
    {
      bodyLimit: 8 * 1024 * 1024,
      preHandler: requirePermission('attachments:manage'),
    },
    async (request, reply) => {
      const { bugId } = request.params as { bugId: string };
      const input = uploadAttachmentSchema.parse(request.body);
      const db = getDb();
      const orgId = request.orgCtx!.organizationId;

      const bug = await db.collection('bug_reports').findOne({ id: bugId, organization_id: orgId });
      if (!bug) throw Errors.notFound('Bug report not found');

      const data = Buffer.from(input.contentBase64, 'base64');
      if (data.byteLength === 0) throw Errors.validation('Attachment is empty');
      if (data.byteLength > LIMITS.MAX_ATTACHMENT_BYTES) {
        throw Errors.payloadTooLarge('Attachment exceeds 5 MiB limit');
      }

      const id = newId('att');
      const safeExt = input.filename.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);
      const objectKey = `attachments/${orgId}/${bugId}/${id}-${safeExt}`;
      const stored = await objectStorage.putObject(objectKey, data);
      const ts = nowIso();

      await db.collection('attachments').insertOne({
        id,
        organization_id: orgId,
        bug_report_id: bugId,
        uploaded_by: request.authUser!.id,
        filename: input.filename,
        mime_type: input.mimeType,
        byte_size: stored.byteSize,
        object_key: stored.objectKey,
        sha256_digest: stored.sha256Digest,
        created_at: ts,
      });

      const signed = signDownloadToken({ attachmentId: id, orgId, ttlSeconds: 300 });
      return ok(
        reply,
        {
          id,
          filename: input.filename,
          mimeType: input.mimeType,
          byteSize: stored.byteSize,
          downloadUrl: `/api/v1/attachments/${id}/download?token=${encodeURIComponent(signed.token)}`,
          expiresAt: signed.expiresAt,
          createdAt: ts,
        },
        201
      );
    }
  );

  app.get('/api/v1/attachments/:attachmentId/download', async (request, reply) => {
    const { attachmentId } = request.params as { attachmentId: string };
    const { token } = request.query as { token?: string };
    if (!token) throw Errors.unauthorized('Signed download token is required');

    const verified = verifyDownloadToken(token);
    if (!verified || verified.attachmentId !== attachmentId) {
      throw Errors.forbidden('Download URL is invalid or expired');
    }

    const db = getDb();
    const row = (await db.collection('attachments').findOne({
      id: attachmentId,
      organization_id: verified.orgId,
    })) as { filename: string; mime_type: string; object_key: string } | null;

    if (!row) throw Errors.notFound('Attachment not found');

    const bytes = await objectStorage.getObject(row.object_key);
    if (!bytes) throw Errors.notFound('Attachment file missing from object store');

    reply
      .header('Content-Type', row.mime_type)
      .header('Content-Disposition', `attachment; filename="${row.filename.replace(/"/g, '')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, max-age=60')
      .send(bytes);
  });
}
