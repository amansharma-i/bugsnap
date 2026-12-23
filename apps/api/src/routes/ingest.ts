import { FastifyInstance } from 'fastify';
import {
  Errors,
  ingestBatchSchema,
  normalizeOrigin,
  redactText,
  sanitizeUrlForTelemetry,
} from '@bugsnap/shared';
import { config } from '../config.js';
import { getDb, nowIso } from '../db/database.js';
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

      const project = (await db.collection('projects').findOne({
        id: apiKey.projectId,
        organization_id: apiKey.organizationId,
      })) as { id: string; retention_days: number; status: string } | null;

      if (!project || project.status !== 'active') {
        throw Errors.forbidden('Project is paused or archived and not accepting recordings');
      }

      const registeredWebsites = (await db
        .collection('websites')
        .find({ project_id: apiKey.projectId, organization_id: apiKey.organizationId })
        .toArray()) as Array<{ origin: string }>;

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

      let recording = (await db.collection('recordings').findOne({
        project_id: apiKey.projectId,
        session_id: payload.sessionId,
      })) as { id: string } | null;

      if (!recording) {
        const recId = newId('rec');
        await db.collection('recordings').updateOne(
          { project_id: apiKey.projectId, session_id: payload.sessionId },
          {
            $setOnInsert: {
              id: recId,
              organization_id: apiKey.organizationId,
              project_id: apiKey.projectId,
              session_id: payload.sessionId,
              status: 'processing',
              source: payload.source,
              page_url: cleanPageUrl,
              page_title: cleanTitle,
              user_agent: (payload.userAgent ?? '').slice(0, 300),
              viewport_width: payload.viewportWidth,
              viewport_height: payload.viewportHeight,
              consent_granted: 1,
              consent_policy_version: payload.consentPolicyVersion,
              started_at: payload.startedAt,
              ended_at: payload.endedAt ?? null,
              duration_ms: 0,
              event_count: 0,
              error_count: 0,
              tags_json: JSON.stringify(payload.sessionTags ?? []),
              is_demo: payload.source === 'demo' ? 1 : 0,
              expires_at: expiresAt,
              created_at: ts,
              updated_at: ts,
            },
          },
          { upsert: true }
        );
        recording = (await db.collection('recordings').findOne({
          project_id: apiKey.projectId,
          session_id: payload.sessionId,
        })) as { id: string };
      }

      const existingBatch = (await db.collection('recording_batches').findOne({
        recording_id: recording.id,
        idempotency_key: payload.idempotencyKey,
      })) as { id: string; sequence_number: number; event_count: number; status: string } | null;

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
        await db.collection('recording_batches').insertOne({
          id: batchId,
          organization_id: apiKey.organizationId,
          project_id: apiKey.projectId,
          recording_id: recording.id,
          idempotency_key: payload.idempotencyKey,
          sequence_number: payload.sequenceNumber,
          object_key: stored.objectKey,
          sha256_digest: stored.sha256Digest,
          byte_size: stored.byteSize,
          event_count: payload.events.length,
          status: 'queued',
          processed_at: null,
          created_at: ts,
        });
        await enqueueIngestionJob(db, batchId);
      } catch (err) {
        await db.collection('recording_batches').deleteOne({ id: batchId }).catch(() => {});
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
