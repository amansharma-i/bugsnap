import { FastifyInstance } from 'fastify';
import {
  Errors,
  ingestBatchSchema,
  normalizeOrigin,
  redactText,
  sanitizeUrlForTelemetry,
} from '@bugsnap/shared';
import { config } from '../config.js';
import { getDb, nowIso, withTransaction } from '../db/database.js';
import { requireApiKey } from '../middleware/auth.js';
import { ok } from '../middleware/errorHandler.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { newId } from '../services/crypto.js';
import { enqueueIngestionJob } from '../services/queue.js';
import { objectStorage } from '../services/storage.js';

export async function ingestRoutes(app: FastifyInstance): Promise<void> {
  const ingestLimiter = createRateLimiter('ingest', config.rateLimitIngestMax);

  app.post(
    '/api/v1/ingest/batches',
    {
      bodyLimit: config.ingestMaxBatchBytes,
      preHandler: [requireApiKey, ingestLimiter],
    },
    async (request, reply) => {
      const apiKey = request.apiKeyCtx!;
      const payload = ingestBatchSchema.parse(request.body);
      const db = getDb();

      // Verify project is active and fetch retention policy
      const project = db
        .prepare(`SELECT id, retention_days, status FROM projects WHERE id = ? AND organization_id = ?`)
        .get(apiKey.projectId, apiKey.organizationId) as
        | { id: string; retention_days: number; status: string }
        | undefined;

      if (!project || project.status !== 'active') {
        throw Errors.forbidden('Project is paused or archived and not accepting recordings');
      }

      // Enforce authorized website origin restriction (if project has registered websites)
      const registeredWebsites = db
        .prepare(`SELECT origin FROM websites WHERE project_id = ? AND organization_id = ?`)
        .all(apiKey.projectId, apiKey.organizationId) as Array<{ origin: string }>;

      if (registeredWebsites.length > 0) {
        const pageOrigin = normalizeOrigin(payload.pageUrl);
        const requestOrigin = request.headers.origin ? normalizeOrigin(request.headers.origin) : null;
        const allowed = new Set(registeredWebsites.map((w) => w.origin.toLowerCase()));
        const candidateOrigin = requestOrigin ?? pageOrigin;
        if (!candidateOrigin || !allowed.has(candidateOrigin)) {
          throw Errors.originNotAuthorized(
            `Origin ${candidateOrigin ?? 'unknown'} is not registered as authorized for this project`
          );
        }
      }

      const rawJson = JSON.stringify(payload);
      const rawBuffer = Buffer.from(rawJson, 'utf8');
      if (rawBuffer.byteLength > config.ingestMaxBatchBytes) {
        throw Errors.payloadTooLarge();
      }

      const ts = nowIso();
      const expiresAt = new Date(Date.now() + project.retention_days * 86400_000).toISOString();
      const cleanPageUrl = sanitizeUrlForTelemetry(payload.pageUrl).slice(0, 1024);
      const cleanTitle = redactText(payload.pageTitle ?? '').slice(0, 200);

      // Upsert recording row deterministically per (project_id, session_id)
      let recording = db
        .prepare(`SELECT id FROM recordings WHERE project_id = ? AND session_id = ?`)
        .get(apiKey.projectId, payload.sessionId) as { id: string } | undefined;

      if (!recording) {
        const recId = newId('rec');
        db.prepare(
          `INSERT INTO recordings
            (id, organization_id, project_id, session_id, status, source, page_url, page_title, user_agent, viewport_width, viewport_height, consent_granted, consent_policy_version, started_at, ended_at, tags_json, is_demo, expires_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'processing', ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(project_id, session_id) DO NOTHING`
        ).run(
          recId,
          apiKey.organizationId,
          apiKey.projectId,
          payload.sessionId,
          payload.source,
          cleanPageUrl,
          cleanTitle,
          (payload.userAgent ?? '').slice(0, 300),
          payload.viewportWidth,
          payload.viewportHeight,
          payload.consentPolicyVersion,
          payload.startedAt,
          payload.endedAt ?? null,
          JSON.stringify(payload.sessionTags ?? []),
          payload.source === 'demo' ? 1 : 0,
          expiresAt,
          ts,
          ts
        );
        recording = db
          .prepare(`SELECT id FROM recordings WHERE project_id = ? AND session_id = ?`)
          .get(apiKey.projectId, payload.sessionId) as { id: string };
      }

      // Idempotency check: safely return prior acknowledgement for duplicate retries
      const existingBatch = db
        .prepare(
          `SELECT id, sequence_number, event_count, status
           FROM recording_batches
           WHERE recording_id = ? AND idempotency_key = ?`
        )
        .get(recording.id, payload.idempotencyKey) as
        | { id: string; sequence_number: number; event_count: number; status: string }
        | undefined;

      if (existingBatch) {
        return ok(
          reply,
          {
            recordingId: recording.id,
            batchId: existingBatch.id,
            sequenceNumber: existingBatch.sequence_number,
            acceptedEvents: existingBatch.event_count,
            duplicate: true,
            status: existingBatch.status,
          },
          202
        );
      }

      const batchId = newId('bat');
      const objectKey = `batches/${apiKey.organizationId}/${apiKey.projectId}/${recording.id}/${batchId}.json`;
      const stored = await objectStorage.putObject(objectKey, rawBuffer);

      try {
        withTransaction(db, () => {
          db.prepare(
            `INSERT INTO recording_batches
              (id, organization_id, project_id, recording_id, idempotency_key, sequence_number, object_key, sha256_digest, byte_size, event_count, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`
          ).run(
            batchId,
            apiKey.organizationId,
            apiKey.projectId,
            recording!.id,
            payload.idempotencyKey,
            payload.sequenceNumber,
            stored.objectKey,
            stored.sha256Digest,
            stored.byteSize,
            payload.events.length,
            ts
          );
          enqueueIngestionJob(db, batchId);
        });
      } catch (err) {
        await objectStorage.deleteObject(stored.objectKey);
        throw err;
      }

      return ok(
        reply,
        {
          recordingId: recording.id,
          batchId,
          sequenceNumber: payload.sequenceNumber,
          acceptedEvents: payload.events.length,
          duplicate: false,
          status: 'queued',
        },
        202
      );
    }
  );
}
