import { Errors } from '@bugsnap/shared';
import { config } from '../config.js';
import { DbInstance, nowIso } from '../db/database.js';
import { newId } from './crypto.js';

export interface IngestionJobRow {
  id: string;
  batch_id: string;
  status: 'pending' | 'processing' | 'done' | 'dead';
  attempts: number;
  max_attempts: number;
  next_run_at: number;
  locked_until: number | null;
  last_error: string | null;
}

export interface QueueStats {
  pending: number;
  processing: number;
  done: number;
  dead: number;
  maxDepth: number;
}

export function getQueueStats(db: DbInstance): QueueStats {
  const rows = db
    .prepare(`SELECT status, COUNT(*) as count FROM ingestion_jobs GROUP BY status`)
    .all() as Array<{ status: string; count: number }>;
  const map: Record<string, number> = { pending: 0, processing: 0, done: 0, dead: 0 };
  for (const r of rows) {
    map[r.status] = Number(r.count);
  }
  return {
    pending: map.pending ?? 0,
    processing: map.processing ?? 0,
    done: map.done ?? 0,
    dead: map.dead ?? 0,
    maxDepth: config.ingestQueueMaxDepth,
  };
}

export function enqueueIngestionJob(db: DbInstance, batchId: string): string {
  // Enforce bounded queue depth (backpressure)
  const depthRow = db
    .prepare(`SELECT COUNT(*) as count FROM ingestion_jobs WHERE status IN ('pending', 'processing')`)
    .get() as { count: number };
  if (Number(depthRow.count) >= config.ingestQueueMaxDepth) {
    throw Errors.queueFull();
  }

  const jobId = newId('job');
  const ts = nowIso();
  db.prepare(
    `INSERT INTO ingestion_jobs (id, batch_id, status, attempts, max_attempts, next_run_at, created_at, updated_at)
     VALUES (?, ?, 'pending', 0, ?, ?, ?, ?)
     ON CONFLICT(batch_id) DO NOTHING`
  ).run(jobId, batchId, config.ingestMaxRetries, Date.now(), ts, ts);
  return jobId;
}

export function claimNextJob(db: DbInstance, leaseMs = 30_000): IngestionJobRow | null {
  const now = Date.now();
  const candidate = db
    .prepare(
      `SELECT id, batch_id, status, attempts, max_attempts, next_run_at, locked_until, last_error
       FROM ingestion_jobs
       WHERE (status = 'pending' AND next_run_at <= ?)
          OR (status = 'processing' AND locked_until IS NOT NULL AND locked_until < ?)
       ORDER BY next_run_at ASC
       LIMIT 1`
    )
    .get(now, now) as IngestionJobRow | undefined;

  if (!candidate) return null;

  const updated = db
    .prepare(
      `UPDATE ingestion_jobs
       SET status = 'processing', locked_until = ?, attempts = attempts + 1, updated_at = ?
       WHERE id = ? AND ((status = 'pending' AND next_run_at <= ?) OR (status = 'processing' AND locked_until < ?))`
    )
    .run(now + leaseMs, nowIso(), candidate.id, now, now);

  if (updated.changes === 0) return null;
  return { ...candidate, attempts: candidate.attempts + 1, status: 'processing', locked_until: now + leaseMs };
}

export function markJobDone(db: DbInstance, jobId: string): void {
  db.prepare(
    `UPDATE ingestion_jobs SET status = 'done', locked_until = NULL, last_error = NULL, updated_at = ? WHERE id = ?`
  ).run(nowIso(), jobId);
}

export function markJobFailed(db: DbInstance, job: IngestionJobRow, errMessage: string): void {
  const safeErr = errMessage.slice(0, 500);
  if (job.attempts >= job.max_attempts) {
    db.prepare(
      `UPDATE ingestion_jobs SET status = 'dead', locked_until = NULL, last_error = ?, updated_at = ? WHERE id = ?`
    ).run(safeErr, nowIso(), job.id);
  } else {
    // Exponential backoff + jitter
    const baseMs = Math.min(1000 * Math.pow(2, job.attempts), 60_000);
    const jitterMs = Math.floor(Math.random() * 500);
    db.prepare(
      `UPDATE ingestion_jobs
       SET status = 'pending', locked_until = NULL, next_run_at = ?, last_error = ?, updated_at = ?
       WHERE id = ?`
    ).run(Date.now() + baseMs + jitterMs, safeErr, nowIso(), job.id);
  }
}
