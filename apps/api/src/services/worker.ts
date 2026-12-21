import {
  IngestBatchInput,
  redactObject,
  redactText,
  sanitizeUrlForTelemetry,
} from '@bugsnap/shared';
import { DbInstance, nowIso, withTransaction } from '../db/database.js';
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
  const job = claimNextJob(db);
  if (!job) return false;

  try {
    const batch = db
      .prepare(
        `SELECT id, organization_id, project_id, recording_id, object_key, sha256_digest
         FROM recording_batches WHERE id = ?`
      )
      .get(job.batch_id) as BatchRow | undefined;

    if (!batch) {
      markJobDone(db, job.id);
      return true;
    }

    db.prepare(`UPDATE recording_batches SET status = 'processing' WHERE id = ?`).run(batch.id);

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

    withTransaction(db, () => {
      const insertEvent = db.prepare(
        `INSERT INTO recording_events
          (id, organization_id, recording_id, batch_id, event_id, type, timestamp_ms, url, level, message, selector, x, y, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(recording_id, event_id) DO NOTHING`
      );

      const insertError = db.prepare(
        `INSERT INTO error_events
          (id, organization_id, project_id, recording_id, fingerprint, level, message, stack, url, timestamp_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      let maxTs = payload.endedAt ?? payload.startedAt;
      let minTs = payload.startedAt;

      for (const ev of payload.events) {
        const cleanUrl = ev.url ? sanitizeUrlForTelemetry(ev.url).slice(0, 1024) : null;
        const cleanMsg = ev.message ? redactText(ev.message).slice(0, 4000) : null;
        const cleanStack = ev.stack ? redactText(ev.stack).slice(0, 8000) : null;
        const cleanData = ev.data ? JSON.stringify(redactObject(ev.data)) : null;

        if (ev.timestamp > maxTs) maxTs = ev.timestamp;
        if (ev.timestamp < minTs) minTs = ev.timestamp;

        const r = insertEvent.run(
          newId('rev'),
          batch.organization_id,
          batch.recording_id,
          batch.id,
          ev.eventId,
          ev.type,
          ev.timestamp,
          cleanUrl,
          ev.level ?? null,
          cleanMsg,
          ev.selector ? ev.selector.slice(0, 512) : null,
          ev.x ?? null,
          ev.y ?? null,
          cleanData
        );

        if (r.changes > 0) {
          insertedEvents++;
          if (
            ev.type === 'console_error' ||
            ev.type === 'runtime_error' ||
            ev.type === 'unhandled_rejection'
          ) {
            newErrors++;
            const fingerprint = sha256Hex(`${batch.project_id}:${ev.type}:${(cleanMsg ?? '').slice(0, 120)}`).slice(0, 24);
            insertError.run(
              newId('err'),
              batch.organization_id,
              batch.project_id,
              batch.recording_id,
              fingerprint,
              ev.level ?? 'error',
              cleanMsg ?? 'Unknown browser error',
              cleanStack,
              cleanUrl,
              ev.timestamp,
              nowIso()
            );
          }
        }
      }

      const recStatus = payload.status === 'completed' ? 'completed' : payload.status === 'paused' ? 'paused' : 'active';
      const durationMs = Math.max(0, maxTs - minTs);

      db.prepare(
        `UPDATE recordings
         SET event_count = event_count + ?,
             error_count = error_count + ?,
             duration_ms = MAX(duration_ms, ?),
             ended_at = CASE WHEN ? IS NOT NULL THEN ? ELSE ended_at END,
             status = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(
        insertedEvents,
        newErrors,
        durationMs,
        payload.endedAt ?? null,
        payload.endedAt ?? null,
        recStatus,
        nowIso(),
        batch.recording_id
      );

      db.prepare(
        `UPDATE recording_batches SET status = 'processed', processed_at = ? WHERE id = ?`
      ).run(nowIso(), batch.id);
    });

    markJobDone(db, job.id);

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
    logger.error('Ingestion worker job failed', { jobId: job.id, batchId: job.batch_id, error: message, attempt: job.attempts });
    markJobFailed(db, job, message);
    db.prepare(`UPDATE recording_batches SET status = 'failed' WHERE id = ?`).run(job.batch_id);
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
          logger.error('Ingestion worker loop error', { error: err instanceof Error ? err.message : String(err) });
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
