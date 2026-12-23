import {
  IngestBatchInput,
  redactObject,
  redactText,
  sanitizeUrlForTelemetry,
} from '@bugsnap/shared';
import { DbInstance, nowIso } from '../db/database.js';
import { logger } from '../logger.js';
import { newId, sha256Hex } from './crypto.js';
import { claimNextJob, markJobDone, markJobFailed } from './queue.js';
import { objectStorage } from './storage.js';
import { broadcastOrgEvent } from '../ws.js';

interface BatchRow {
  id: string;
  organization_id: string;
  project_id: string;
  recording_id: string;
  object_key: string;
  sha256_digest: string;
}

export async function processSingleBatchJob(db: DbInstance): Promise<boolean> {
  const job = await claimNextJob(db);
  if (!job) return false;

  try {
    const batch = (await db.collection('recording_batches').findOne({
      id: job.batch_id,
    })) as BatchRow | null;

    if (!batch) {
      await markJobDone(db, job.id);
      return true;
    }

    await db.collection('recording_batches').updateOne(
      { id: batch.id },
      { $set: { status: 'processing' } }
    );

    const rawBytes = await objectStorage.getObject(batch.object_key);
    if (!rawBytes) {
      throw new Error(`Missing batch object blob: ${batch.object_key}`);
    }

    const digest = sha256Hex(rawBytes);
    if (digest !== batch.sha256_digest) {
      throw new Error('Batch integrity check failed (SHA-256 mismatch)');
    }

    const payload = JSON.parse(rawBytes.toString('utf8')) as IngestBatchInput;
    let newErrors = 0;
    let insertedEvents = 0;

    let maxTs = payload.endedAt ?? payload.startedAt;
    let minTs = payload.startedAt;

    const eventsToInsert: Array<Record<string, unknown>> = [];
    const errorsToInsert: Array<Record<string, unknown>> = [];

    // Deduplicate against already stored event_ids for this recording
    const existingEvents = (await db
      .collection('recording_events')
      .find({
        recording_id: batch.recording_id,
        event_id: { $in: payload.events.map((e) => e.eventId) },
      })
      .toArray()) as Array<{ event_id: string }>;
    const existingIds = new Set(existingEvents.map((e) => e.event_id));

    for (const ev of payload.events) {
      const cleanUrl = ev.url ? sanitizeUrlForTelemetry(ev.url).slice(0, 1024) : null;
      const cleanMsg = ev.message ? redactText(ev.message).slice(0, 4000) : null;
      const cleanStack = ev.stack ? redactText(ev.stack).slice(0, 8000) : null;
      const cleanData = ev.data ? JSON.stringify(redactObject(ev.data)) : null;

      if (ev.timestamp > maxTs) maxTs = ev.timestamp;
      if (ev.timestamp < minTs) minTs = ev.timestamp;

      if (existingIds.has(ev.eventId)) continue;
      existingIds.add(ev.eventId);

      eventsToInsert.push({
        id: newId('rev'),
        organization_id: batch.organization_id,
        recording_id: batch.recording_id,
        batch_id: batch.id,
        event_id: ev.eventId,
        type: ev.type,
        timestamp_ms: ev.timestamp,
        url: cleanUrl,
        level: ev.level ?? null,
        message: cleanMsg,
        selector: ev.selector ? ev.selector.slice(0, 512) : null,
        x: ev.x ?? null,
        y: ev.y ?? null,
        payload_json: cleanData,
      });
      insertedEvents++;

      if (
        ev.type === 'console_error' ||
        ev.type === 'runtime_error' ||
        ev.type === 'unhandled_rejection'
      ) {
        newErrors++;
        const fingerprint = sha256Hex(
          `${batch.project_id}:${ev.type}:${(cleanMsg ?? '').slice(0, 120)}`
        ).slice(0, 24);
        errorsToInsert.push({
          id: newId('err'),
          organization_id: batch.organization_id,
          project_id: batch.project_id,
          recording_id: batch.recording_id,
          fingerprint,
          level: ev.level ?? 'error',
          message: cleanMsg ?? 'Unknown browser error',
          stack: cleanStack,
          url: cleanUrl,
          timestamp_ms: ev.timestamp,
          created_at: nowIso(),
        });
      }
    }

    if (eventsToInsert.length > 0) {
      await db.collection('recording_events').insertMany(eventsToInsert, { ordered: false });
    }
    if (errorsToInsert.length > 0) {
      await db.collection('error_events').insertMany(errorsToInsert);
    }

    const recStatus =
      payload.status === 'completed'
        ? 'completed'
        : payload.status === 'paused'
        ? 'paused'
        : 'active';
    const durationMs = Math.max(0, maxTs - minTs);

    const recUpdate: Record<string, unknown> = {
      $inc: { event_count: insertedEvents, error_count: newErrors },
      $max: { duration_ms: durationMs },
      $set: {
        status: recStatus,
        updated_at: nowIso(),
        ...(payload.endedAt ? { ended_at: payload.endedAt } : {}),
      },
    };
    await db.collection('recordings').updateOne({ id: batch.recording_id }, recUpdate);

    await db.collection('recording_batches').updateOne(
      { id: batch.id },
      { $set: { status: 'processed', processed_at: nowIso() } }
    );

    await markJobDone(db, job.id);

    broadcastOrgEvent(batch.organization_id, {
      type: 'recording:updated',
      recordingId: batch.recording_id,
      projectId: batch.project_id,
      insertedEvents,
      newErrors,
      timestamp: Date.now(),
    });

    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Worker processing failure';
    logger.error('Ingestion worker job failed', {
      jobId: job.id,
      batchId: job.batch_id,
      error: message,
      attempt: job.attempts,
    });
    await markJobFailed(db, job, message);
    await db
      .collection('recording_batches')
      .updateOne({ id: job.batch_id }, { $set: { status: 'failed' } });
    return true;
  }
}

export async function drainAllPendingJobs(db: DbInstance, maxIterations = 50): Promise<number> {
  let processed = 0;
  for (let i = 0; i < maxIterations; i++) {
    const didWork = await processSingleBatchJob(db);
    if (!didWork) break;
    processed++;
  }
  return processed;
}

export class IngestionWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(private readonly db: DbInstance, private readonly pollMs = 500) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = true;
      void drainAllPendingJobs(this.db, 10)
        .catch((err) => {
          logger.error('Ingestion worker loop error', {
            error: err instanceof Error ? err.message : String(err),
          });
        })
        .finally(() => {
          this.running = false;
        });
    }, this.pollMs);
    logger.info('Ingestion worker started', { pollMs: this.pollMs });
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('Ingestion worker stopped');
    }
  }
}
