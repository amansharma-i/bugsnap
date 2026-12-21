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

export async function bugRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/bugs', { preHandler: requirePermission('bugs:read') }, async (request, reply) => {
    const query = bugsQuerySchema.parse(request.query);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const clauses = ['b.organization_id = ?'];
    const params: Array<string | number> = [orgId];

    if (query.projectId) {
      clauses.push('b.project_id = ?');
      params.push(query.projectId);
    }
    if (query.status) {
      clauses.push('b.status = ?');
      params.push(query.status);
    }
    if (query.severity) {
      clauses.push('b.severity = ?');
      params.push(query.severity);
    }
    if (query.assigneeId) {
      clauses.push('b.assignee_id = ?');
      params.push(query.assigneeId);
    }
    if (query.search) {
      clauses.push('(b.title LIKE ? OR b.description LIKE ?)');
      const like = `%${query.search}%`;
      params.push(like, like);
    }

    const where = clauses.join(' AND ');
    const total = Number(
      (db.prepare(`SELECT COUNT(*) as c FROM bug_reports b WHERE ${where}`).get(...params) as { c: number }).c
    );
    const offset = (query.page - 1) * query.limit;

    const rows = db
      .prepare(
        `SELECT b.*, p.name as project_name, rep.name as reporter_name, asg.name as assignee_name,
                (SELECT COUNT(*) FROM comments c WHERE c.bug_report_id = b.id) as comment_count,
                (SELECT COUNT(*) FROM attachments a WHERE a.bug_report_id = b.id) as attachment_count
         FROM bug_reports b
         JOIN projects p ON p.id = b.project_id
         LEFT JOIN users rep ON rep.id = b.reporter_id
         LEFT JOIN users asg ON asg.id = b.assignee_id
         WHERE ${where}
         ORDER BY b.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, query.limit, offset) as Array<Record<string, unknown>>;

    return ok(reply, {
      items: rows.map((b) => ({
        id: b.id,
        projectId: b.project_id,
        projectName: b.project_name,
        recordingId: b.recording_id,
        title: b.title,
        description: b.description,
        severity: b.severity,
        status: b.status,
        reproductionSteps: b.reproduction_steps,
        expectedBehavior: b.expected_behavior,
        actualBehavior: b.actual_behavior,
        errorTimestampMs: b.error_timestamp_ms ? Number(b.error_timestamp_ms) : null,
        reporterName: b.reporter_name ?? 'Unknown',
        assigneeId: b.assignee_id,
        assigneeName: b.assignee_name ?? null,
        commentCount: Number(b.comment_count),
        attachmentCount: Number(b.attachment_count),
        tags: JSON.parse(String(b.tags_json || '[]')),
        isDemo: Boolean(b.is_demo),
        createdAt: b.created_at,
        updatedAt: b.updated_at,
      })),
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

    const b = db
      .prepare(
        `SELECT b.*, p.name as project_name, rep.name as reporter_name, asg.name as assignee_name
         FROM bug_reports b
         JOIN projects p ON p.id = b.project_id
         LEFT JOIN users rep ON rep.id = b.reporter_id
         LEFT JOIN users asg ON asg.id = b.assignee_id
         WHERE b.id = ? AND b.organization_id = ?`
      )
      .get(bugId, orgId) as Record<string, unknown> | undefined;

    if (!b) throw Errors.notFound('Bug report not found');

    const comments = db
      .prepare(
        `SELECT c.id, c.body, c.created_at, u.id as author_id, u.name as author_name, u.email as author_email
         FROM comments c
         LEFT JOIN users u ON u.id = c.author_id
         WHERE c.bug_report_id = ? AND c.organization_id = ?
         ORDER BY c.created_at ASC`
      )
      .all(bugId, orgId) as Array<Record<string, unknown>>;

    const attachments = db
      .prepare(
        `SELECT id, filename, mime_type, byte_size, created_at
         FROM attachments WHERE bug_report_id = ? AND organization_id = ?
         ORDER BY created_at DESC`
      )
      .all(bugId, orgId) as Array<{
        id: string;
        filename: string;
        mime_type: string;
        byte_size: number;
        created_at: string;
      }>;

    return ok(reply, {
      id: b.id,
      projectId: b.project_id,
      projectName: b.project_name,
      recordingId: b.recording_id,
      title: b.title,
      description: b.description,
      severity: b.severity,
      status: b.status,
      reproductionSteps: b.reproduction_steps,
      expectedBehavior: b.expected_behavior,
      actualBehavior: b.actual_behavior,
      errorTimestampMs: b.error_timestamp_ms ? Number(b.error_timestamp_ms) : null,
      reporterName: b.reporter_name ?? 'Unknown',
      assigneeId: b.assignee_id,
      assigneeName: b.assignee_name ?? null,
      tags: JSON.parse(String(b.tags_json || '[]')),
      isDemo: Boolean(b.is_demo),
      createdAt: b.created_at,
      updatedAt: b.updated_at,
      comments: comments.map((c) => ({
        id: c.id,
        body: c.body,
        authorId: c.author_id,
        authorName: c.author_name ?? 'Unknown',
        authorEmail: c.author_email ?? '',
        createdAt: c.created_at,
      })),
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

    const project = db
      .prepare(`SELECT id FROM projects WHERE id = ? AND organization_id = ?`)
      .get(input.projectId, orgId);
    if (!project) throw Errors.notFound('Project not found in your organization');

    if (input.recordingId) {
      const rec = db
        .prepare(`SELECT id FROM recordings WHERE id = ? AND organization_id = ?`)
        .get(input.recordingId, orgId);
      if (!rec) throw Errors.notFound('Linked recording not found in your organization');
    }

    if (input.assigneeId) {
      const member = db
        .prepare(`SELECT id FROM memberships WHERE user_id = ? AND organization_id = ?`)
        .get(input.assigneeId, orgId);
      if (!member) throw Errors.validation('Assignee must be a member of your organization');
    }

    const id = newId('bug');
    const ts = nowIso();
    db.prepare(
      `INSERT INTO bug_reports
        (id, organization_id, project_id, recording_id, reporter_id, assignee_id, title, description, severity, status, reproduction_steps, expected_behavior, actual_behavior, error_timestamp_ms, tags_json, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      id,
      orgId,
      input.projectId,
      input.recordingId ?? null,
      request.authUser!.id,
      input.assigneeId ?? null,
      input.title,
      input.description,
      input.severity,
      input.reproductionSteps,
      input.expectedBehavior,
      input.actualBehavior,
      input.errorTimestampMs ?? null,
      JSON.stringify(input.tags ?? []),
      ts,
      ts
    );

    writeAuditLog(db, {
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

    const existing = db.prepare(`SELECT id FROM bug_reports WHERE id = ? AND organization_id = ?`).get(bugId, orgId);
    if (!existing) throw Errors.notFound('Bug report not found');

    if (input.assigneeId) {
      const member = db
        .prepare(`SELECT id FROM memberships WHERE user_id = ? AND organization_id = ?`)
        .get(input.assigneeId, orgId);
      if (!member) throw Errors.validation('Assignee must be a member of your organization');
    }

    const sets: string[] = [];
    const params: Array<string | number | null> = [];
    if (input.title !== undefined) { sets.push('title = ?'); params.push(input.title); }
    if (input.description !== undefined) { sets.push('description = ?'); params.push(input.description); }
    if (input.severity !== undefined) { sets.push('severity = ?'); params.push(input.severity); }
    if (input.status !== undefined) { sets.push('status = ?'); params.push(input.status); }
    if (input.reproductionSteps !== undefined) { sets.push('reproduction_steps = ?'); params.push(input.reproductionSteps); }
    if (input.expectedBehavior !== undefined) { sets.push('expected_behavior = ?'); params.push(input.expectedBehavior); }
    if (input.actualBehavior !== undefined) { sets.push('actual_behavior = ?'); params.push(input.actualBehavior); }
    if (input.assigneeId !== undefined) { sets.push('assignee_id = ?'); params.push(input.assigneeId); }
    if (input.tags !== undefined) { sets.push('tags_json = ?'); params.push(JSON.stringify(input.tags)); }

    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(nowIso());
      params.push(bugId, orgId);
      db.prepare(`UPDATE bug_reports SET ${sets.join(', ')} WHERE id = ? AND organization_id = ?`).run(...params);
    }

    writeAuditLog(db, {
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
    const atts = db
      .prepare(`SELECT object_key FROM attachments WHERE bug_report_id = ? AND organization_id = ?`)
      .all(bugId, orgId) as Array<{ object_key: string }>;

    const r = db.prepare(`DELETE FROM bug_reports WHERE id = ? AND organization_id = ?`).run(bugId, orgId);
    if (r.changes === 0) throw Errors.notFound('Bug report not found');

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

    const bug = db.prepare(`SELECT id FROM bug_reports WHERE id = ? AND organization_id = ?`).get(bugId, orgId);
    if (!bug) throw Errors.notFound('Bug report not found');

    const id = newId('cmt');
    const ts = nowIso();
    db.prepare(
      `INSERT INTO comments (id, organization_id, bug_report_id, author_id, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, orgId, bugId, request.authUser!.id, body, ts);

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

      const bug = db.prepare(`SELECT id FROM bug_reports WHERE id = ? AND organization_id = ?`).get(bugId, orgId);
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

      db.prepare(
        `INSERT INTO attachments
          (id, organization_id, bug_report_id, uploaded_by, filename, mime_type, byte_size, object_key, sha256_digest, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, orgId, bugId, request.authUser!.id, input.filename, input.mimeType, stored.byteSize, stored.objectKey, stored.sha256Digest, ts);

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

  // Short-lived HMAC-signed attachment download endpoint (safe headers, no inline script execution)
  app.get('/api/v1/attachments/:attachmentId/download', async (request, reply) => {
    const { attachmentId } = request.params as { attachmentId: string };
    const { token } = request.query as { token?: string };
    if (!token) throw Errors.unauthorized('Signed download token is required');

    const verified = verifyDownloadToken(token);
    if (!verified || verified.attachmentId !== attachmentId) {
      throw Errors.forbidden('Download URL is invalid or expired');
    }

    const db = getDb();
    const row = db
      .prepare(`SELECT filename, mime_type, object_key FROM attachments WHERE id = ? AND organization_id = ?`)
      .get(attachmentId, verified.orgId) as
      | { filename: string; mime_type: string; object_key: string }
      | undefined;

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
