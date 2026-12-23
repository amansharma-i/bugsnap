import { FastifyInstance } from 'fastify';
import { Errors, recordingsQuerySchema } from '@bugsnap/shared';
import { getDb } from '../db/database.js';
import { requirePermission } from '../middleware/auth.js';
import { ok } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/audit.js';
import { getQueueStats } from '../services/queue.js';
import { objectStorage } from '../services/storage.js';

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function recordingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/dashboard/stats', { preHandler: requirePermission('recordings:read') }, async (request, reply) => {
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const [totalRecordings, totalErrors, activeProjects, openBugs, demoRecordings, projects, recentRecs, recentErrs, activityLogs] =
      await Promise.all([
        db.collection('recordings').countDocuments({ organization_id: orgId }),
        db.collection('error_events').countDocuments({ organization_id: orgId }),
        db.collection('projects').countDocuments({ organization_id: orgId, status: 'active' }),
        db.collection('bug_reports').countDocuments({
          organization_id: orgId,
          status: { $in: ['open', 'investigating', 'in_progress'] },
        }),
        db.collection('recordings').countDocuments({ organization_id: orgId, is_demo: 1 }),
        db.collection('projects').find({ organization_id: orgId }).toArray() as Promise<Array<{ id: string; name: string }>>,
        db
          .collection('recordings')
          .find({ organization_id: orgId })
          .sort({ created_at: -1 })
          .limit(6)
          .toArray() as Promise<Array<Record<string, unknown>>>,
        db
          .collection('error_events')
          .find({ organization_id: orgId })
          .sort({ created_at: -1 })
          .limit(8)
          .toArray() as Promise<Array<Record<string, unknown>>>,
        db
          .collection('audit_logs')
          .find({ organization_id: orgId })
          .sort({ created_at: -1 })
          .limit(8)
          .toArray() as Promise<Array<Record<string, unknown>>>,
      ]);

    const projectMap = new Map(projects.map((p) => [p.id, p.name]));

    const actorIds = Array.from(
      new Set(activityLogs.map((a) => a.actor_id).filter((v): v is string => typeof v === 'string'))
    );
    const actors =
      actorIds.length > 0
        ? ((await db
            .collection('users')
            .find({ id: { $in: actorIds } })
            .toArray()) as Array<{ id: string; name: string }>)
        : [];
    const actorMap = new Map(actors.map((u) => [u.id, u.name]));

    const trendDays: Array<{ date: string; errors: number; recordings: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400_000);
      const dayStr = d.toISOString().slice(0, 10);
      const dayRegex = new RegExp(`^${dayStr}`);
      const [errCount, recCount] = await Promise.all([
        db.collection('error_events').countDocuments({ organization_id: orgId, created_at: { $regex: dayRegex } }),
        db.collection('recordings').countDocuments({ organization_id: orgId, created_at: { $regex: dayRegex } }),
      ]);
      trendDays.push({ date: dayStr, errors: errCount, recordings: recCount });
    }

    return ok(reply, {
      metrics: {
        totalRecordings,
        totalErrors,
        activeProjects,
        openBugs,
        hasDemoData: demoRecordings > 0,
      },
      trends: trendDays,
      recentRecordings: recentRecs.map((r) => ({
        id: r.id,
        sessionId: r.session_id,
        projectId: r.project_id,
        projectName: projectMap.get(String(r.project_id)) ?? 'Project',
        status: r.status,
        source: r.source,
        pageUrl: r.page_url,
        pageTitle: r.page_title,
        durationMs: Number(r.duration_ms),
        eventCount: Number(r.event_count),
        errorCount: Number(r.error_count),
        isDemo: Boolean(r.is_demo),
        createdAt: r.created_at,
      })),
      recentErrors: recentErrs.map((e) => ({
        id: e.id,
        recordingId: e.recording_id,
        projectId: e.project_id,
        projectName: projectMap.get(String(e.project_id)) ?? 'Project',
        level: e.level,
        message: e.message,
        url: e.url,
        timestampMs: Number(e.timestamp_ms),
        createdAt: e.created_at,
      })),
      activity: activityLogs.map((a) => ({
        id: a.id,
        action: a.action,
        resourceType: a.resource_type,
        resourceId: a.resource_id,
        actorName: a.actor_id ? actorMap.get(String(a.actor_id)) ?? 'System' : 'System',
        createdAt: a.created_at,
      })),
      queue: await getQueueStats(db),
    });
  });

  app.get('/api/v1/recordings', { preHandler: requirePermission('recordings:read') }, async (request, reply) => {
    const query = recordingsQuerySchema.parse(request.query);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const filter: Record<string, unknown> = { organization_id: orgId };
    if (query.projectId) filter.project_id = query.projectId;
    if (query.status) filter.status = query.status;
    if (query.source) filter.source = query.source;
    if (query.hasErrors === 'true') filter.error_count = { $gt: 0 };
    else if (query.hasErrors === 'false') filter.error_count = 0;
    if (query.search) {
      const re = new RegExp(escapeRegex(query.search), 'i');
      filter.$or = [{ page_url: { $regex: re } }, { page_title: { $regex: re } }, { session_id: { $regex: re } }];
    }

    const offset = (query.page - 1) * query.limit;
    const [total, rows, projects] = await Promise.all([
      db.collection('recordings').countDocuments(filter),
      db
        .collection('recordings')
        .find(filter)
        .sort({ created_at: -1 })
        .skip(offset)
        .limit(query.limit)
        .toArray() as Promise<Array<Record<string, unknown>>>,
      db.collection('projects').find({ organization_id: orgId }).toArray() as Promise<Array<{ id: string; name: string }>>,
    ]);
    const projectMap = new Map(projects.map((p) => [p.id, p.name]));

    return ok(reply, {
      items: rows.map((r) => ({
        id: r.id,
        sessionId: r.session_id,
        projectId: r.project_id,
        projectName: projectMap.get(String(r.project_id)) ?? 'Project',
        status: r.status,
        source: r.source,
        pageUrl: r.page_url,
        pageTitle: r.page_title,
        userAgent: r.user_agent,
        viewportWidth: Number(r.viewport_width),
        viewportHeight: Number(r.viewport_height),
        consentGranted: Boolean(r.consent_granted),
        consentPolicyVersion: r.consent_policy_version,
        startedAt: Number(r.started_at),
        endedAt: r.ended_at ? Number(r.ended_at) : null,
        durationMs: Number(r.duration_ms),
        eventCount: Number(r.event_count),
        errorCount: Number(r.error_count),
        tags: JSON.parse(String(r.tags_json || '[]')),
        isDemo: Boolean(r.is_demo),
        expiresAt: r.expires_at,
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

  app.get('/api/v1/recordings/:recordingId', { preHandler: requirePermission('recordings:read') }, async (request, reply) => {
    const { recordingId } = request.params as { recordingId: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const r = (await db.collection('recordings').findOne({
      id: recordingId,
      organization_id: orgId,
    })) as Record<string, unknown> | null;

    if (!r) throw Errors.notFound('Recording not found');

    const [project, errors, bugs] = await Promise.all([
      db.collection('projects').findOne({ id: String(r.project_id) }) as Promise<{ name: string } | null>,
      db
        .collection('error_events')
        .find({ recording_id: recordingId, organization_id: orgId })
        .sort({ timestamp_ms: 1 })
        .toArray() as Promise<Array<Record<string, unknown>>>,
      db
        .collection('bug_reports')
        .find({ recording_id: recordingId, organization_id: orgId })
        .sort({ created_at: -1 })
        .toArray() as Promise<Array<Record<string, unknown>>>,
    ]);

    return ok(reply, {
      id: r.id,
      sessionId: r.session_id,
      projectId: r.project_id,
      projectName: project?.name ?? 'Project',
      status: r.status,
      source: r.source,
      pageUrl: r.page_url,
      pageTitle: r.page_title,
      userAgent: r.user_agent,
      viewportWidth: Number(r.viewport_width),
      viewportHeight: Number(r.viewport_height),
      consentGranted: Boolean(r.consent_granted),
      consentPolicyVersion: r.consent_policy_version,
      startedAt: Number(r.started_at),
      endedAt: r.ended_at ? Number(r.ended_at) : null,
      durationMs: Number(r.duration_ms),
      eventCount: Number(r.event_count),
      errorCount: Number(r.error_count),
      tags: JSON.parse(String(r.tags_json || '[]')),
      isDemo: Boolean(r.is_demo),
      expiresAt: r.expires_at,
      createdAt: r.created_at,
      errors: errors.map((e) => ({
        id: e.id,
        fingerprint: e.fingerprint,
        level: e.level,
        message: e.message,
        stack: e.stack,
        url: e.url,
        timestampMs: Number(e.timestamp_ms),
        createdAt: e.created_at,
      })),
      bugReports: bugs.map((b) => ({
        id: b.id,
        title: b.title,
        severity: b.severity,
        status: b.status,
        createdAt: b.created_at,
      })),
    });
  });

  app.get('/api/v1/recordings/:recordingId/events', { preHandler: requirePermission('recordings:read') }, async (request, reply) => {
    const { recordingId } = request.params as { recordingId: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const rec = (await db.collection('recordings').findOne({
      id: recordingId,
      organization_id: orgId,
    })) as { id: string; started_at: number } | null;
    if (!rec) throw Errors.notFound('Recording not found');

    const events = (await db
      .collection('recording_events')
      .find({ recording_id: recordingId, organization_id: orgId })
      .sort({ timestamp_ms: 1 })
      .limit(2000)
      .toArray()) as Array<{
      event_id: string;
      type: string;
      timestamp_ms: number;
      url: string | null;
      level: string | null;
      message: string | null;
      selector: string | null;
      x: number | null;
      y: number | null;
      payload_json: string | null;
    }>;

    return ok(reply, {
      recordingId,
      startedAt: Number(rec.started_at),
      events: events.map((ev) => ({
        eventId: ev.event_id,
        type: ev.type,
        timestamp: Number(ev.timestamp_ms),
        offsetMs: Math.max(0, Number(ev.timestamp_ms) - Number(rec.started_at)),
        url: ev.url,
        level: ev.level,
        message: ev.message,
        selector: ev.selector,
        x: ev.x,
        y: ev.y,
        data: ev.payload_json ? JSON.parse(ev.payload_json) : undefined,
      })),
    });
  });

  app.delete('/api/v1/recordings/:recordingId', { preHandler: requirePermission('recordings:delete') }, async (request, reply) => {
    const { recordingId } = request.params as { recordingId: string };
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const batches = (await db
      .collection('recording_batches')
      .find({ recording_id: recordingId, organization_id: orgId })
      .toArray()) as Array<{ object_key: string }>;

    const res = await db.collection('recordings').deleteOne({ id: recordingId, organization_id: orgId });
    if (res.deletedCount === 0) throw Errors.notFound('Recording not found');

    await Promise.all([
      db.collection('recording_batches').deleteMany({ recording_id: recordingId, organization_id: orgId }),
      db.collection('recording_events').deleteMany({ recording_id: recordingId, organization_id: orgId }),
      db.collection('error_events').deleteMany({ recording_id: recordingId, organization_id: orgId }),
    ]);

    for (const b of batches) {
      await objectStorage.deleteObject(b.object_key);
    }

    await writeAuditLog(db, {
      organizationId: orgId,
      actorId: request.authUser!.id,
      action: 'recording.deleted',
      resourceType: 'recording',
      resourceId: recordingId,
      ipAddress: request.ip,
    });

    return ok(reply, { deleted: true });
  });
}
