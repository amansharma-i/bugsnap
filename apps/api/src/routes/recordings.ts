import { FastifyInstance } from 'fastify';
import { Errors, recordingsQuerySchema } from '@bugsnap/shared';
import { getDb } from '../db/database.js';
import { requirePermission } from '../middleware/auth.js';
import { ok } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/audit.js';
import { getQueueStats } from '../services/queue.js';
import { objectStorage } from '../services/storage.js';

export async function recordingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/dashboard/stats', { preHandler: requirePermission('recordings:read') }, async (request, reply) => {
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const totalRecordings = Number(
      (db.prepare(`SELECT COUNT(*) as c FROM recordings WHERE organization_id = ?`).get(orgId) as { c: number }).c
    );
    const totalErrors = Number(
      (db.prepare(`SELECT COUNT(*) as c FROM error_events WHERE organization_id = ?`).get(orgId) as { c: number }).c
    );
    const activeProjects = Number(
      (db.prepare(`SELECT COUNT(*) as c FROM projects WHERE organization_id = ? AND status = 'active'`).get(orgId) as { c: number }).c
    );
    const openBugs = Number(
      (db.prepare(`SELECT COUNT(*) as c FROM bug_reports WHERE organization_id = ? AND status IN ('open', 'investigating', 'in_progress')`).get(orgId) as { c: number }).c
    );
    const demoRecordings = Number(
      (db.prepare(`SELECT COUNT(*) as c FROM recordings WHERE organization_id = ? AND is_demo = 1`).get(orgId) as { c: number }).c
    );

    const recentRecordings = db
      .prepare(
        `SELECT r.id, r.session_id, r.project_id, p.name as project_name, r.status, r.source, r.page_url, r.page_title, r.duration_ms, r.event_count, r.error_count, r.is_demo, r.created_at
         FROM recordings r
         JOIN projects p ON p.id = r.project_id
         WHERE r.organization_id = ?
         ORDER BY r.created_at DESC
         LIMIT 6`
      )
      .all(orgId) as Array<Record<string, unknown>>;

    const recentErrors = db
      .prepare(
        `SELECT e.id, e.recording_id, e.project_id, p.name as project_name, e.level, e.message, e.url, e.timestamp_ms, e.created_at
         FROM error_events e
         JOIN projects p ON p.id = e.project_id
         WHERE e.organization_id = ?
         ORDER BY e.created_at DESC
         LIMIT 8`
      )
      .all(orgId) as Array<Record<string, unknown>>;

    // Build 7-day trend buckets from actual DB records
    const trendDays: Array<{ date: string; errors: number; recordings: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400_000);
      const dayStr = d.toISOString().slice(0, 10);
      const errCount = Number(
        (
          db
            .prepare(`SELECT COUNT(*) as c FROM error_events WHERE organization_id = ? AND substr(created_at, 1, 10) = ?`)
            .get(orgId, dayStr) as { c: number }
        ).c
      );
      const recCount = Number(
        (
          db
            .prepare(`SELECT COUNT(*) as c FROM recordings WHERE organization_id = ? AND substr(created_at, 1, 10) = ?`)
            .get(orgId, dayStr) as { c: number }
        ).c
      );
      trendDays.push({ date: dayStr, errors: errCount, recordings: recCount });
    }

    const activity = db
      .prepare(
        `SELECT a.id, a.action, a.resource_type, a.resource_id, a.created_at, u.name as actor_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.organization_id = ?
         ORDER BY a.created_at DESC
         LIMIT 8`
      )
      .all(orgId) as Array<{
        id: string;
        action: string;
        resource_type: string;
        resource_id: string | null;
        created_at: string;
        actor_name: string | null;
      }>;

    return ok(reply, {
      metrics: {
        totalRecordings,
        totalErrors,
        activeProjects,
        openBugs,
        hasDemoData: demoRecordings > 0,
      },
      trends: trendDays,
      recentRecordings: recentRecordings.map((r) => ({
        id: r.id,
        sessionId: r.session_id,
        projectId: r.project_id,
        projectName: r.project_name,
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
      recentErrors: recentErrors.map((e) => ({
        id: e.id,
        recordingId: e.recording_id,
        projectId: e.project_id,
        projectName: e.project_name,
        level: e.level,
        message: e.message,
        url: e.url,
        timestampMs: Number(e.timestamp_ms),
        createdAt: e.created_at,
      })),
      activity: activity.map((a) => ({
        id: a.id,
        action: a.action,
        resourceType: a.resource_type,
        resourceId: a.resource_id,
        actorName: a.actor_name ?? 'System',
        createdAt: a.created_at,
      })),
      queue: getQueueStats(db),
    });
  });

  app.get('/api/v1/recordings', { preHandler: requirePermission('recordings:read') }, async (request, reply) => {
    const query = recordingsQuerySchema.parse(request.query);
    const db = getDb();
    const orgId = request.orgCtx!.organizationId;

    const clauses = ['r.organization_id = ?'];
    const params: Array<string | number> = [orgId];

    if (query.projectId) {
      clauses.push('r.project_id = ?');
      params.push(query.projectId);
    }
    if (query.status) {
      clauses.push('r.status = ?');
      params.push(query.status);
    }
    if (query.source) {
      clauses.push('r.source = ?');
      params.push(query.source);
    }
    if (query.hasErrors === 'true') {
      clauses.push('r.error_count > 0');
    } else if (query.hasErrors === 'false') {
      clauses.push('r.error_count = 0');
    }
    if (query.search) {
      clauses.push('(r.page_url LIKE ? OR r.page_title LIKE ? OR r.session_id LIKE ?)');
      const like = `%${query.search}%`;
      params.push(like, like, like);
    }

    const where = clauses.join(' AND ');
    const total = Number(
      (db.prepare(`SELECT COUNT(*) as c FROM recordings r WHERE ${where}`).get(...params) as { c: number }).c
    );
    const offset = (query.page - 1) * query.limit;

    const rows = db
      .prepare(
        `SELECT r.*, p.name as project_name
         FROM recordings r
         JOIN projects p ON p.id = r.project_id
         WHERE ${where}
         ORDER BY r.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, query.limit, offset) as Array<Record<string, unknown>>;

    return ok(reply, {
      items: rows.map((r) => ({
        id: r.id,
        sessionId: r.session_id,
        projectId: r.project_id,
        projectName: r.project_name,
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

    const r = db
      .prepare(
        `SELECT r.*, p.name as project_name
         FROM recordings r
         JOIN projects p ON p.id = r.project_id
         WHERE r.id = ? AND r.organization_id = ?`
      )
      .get(recordingId, orgId) as Record<string, unknown> | undefined;

    if (!r) throw Errors.notFound('Recording not found');

    const errors = db
      .prepare(
        `SELECT id, fingerprint, level, message, stack, url, timestamp_ms, created_at
         FROM error_events WHERE recording_id = ? AND organization_id = ?
         ORDER BY timestamp_ms ASC`
      )
      .all(recordingId, orgId) as Array<Record<string, unknown>>;

    const bugs = db
      .prepare(
        `SELECT id, title, severity, status, created_at
         FROM bug_reports WHERE recording_id = ? AND organization_id = ?
         ORDER BY created_at DESC`
      )
      .all(recordingId, orgId) as Array<Record<string, unknown>>;

    return ok(reply, {
      id: r.id,
      sessionId: r.session_id,
      projectId: r.project_id,
      projectName: r.project_name,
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

    const rec = db
      .prepare(`SELECT id, started_at FROM recordings WHERE id = ? AND organization_id = ?`)
      .get(recordingId, orgId) as { id: string; started_at: number } | undefined;
    if (!rec) throw Errors.notFound('Recording not found');

    const events = db
      .prepare(
        `SELECT event_id, type, timestamp_ms, url, level, message, selector, x, y, payload_json
         FROM recording_events
         WHERE recording_id = ? AND organization_id = ?
         ORDER BY timestamp_ms ASC
         LIMIT 2000`
      )
      .all(recordingId, orgId) as Array<{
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

    const batches = db
      .prepare(`SELECT object_key FROM recording_batches WHERE recording_id = ? AND organization_id = ?`)
      .all(recordingId, orgId) as Array<{ object_key: string }>;

    const res = db
      .prepare(`DELETE FROM recordings WHERE id = ? AND organization_id = ?`)
      .run(recordingId, orgId);
    if (res.changes === 0) throw Errors.notFound('Recording not found');

    for (const b of batches) {
      await objectStorage.deleteObject(b.object_key);
    }

    writeAuditLog(db, {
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
