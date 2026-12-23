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

export async function getQueueStats(db: DbInstance): Promise<QueueStats> {
  const col = db.collection('ingestion_jobs');
  const [pending, processing, done, dead] = await Promise.all([
    col.countDocuments({ status: 'pending' }),
    col.countDocuments({ status: 'processing' }),
    col.countDocuments({ status: 'done' }),
    col.countDocuments({ status: 'dead' }),
  ]);
  return {
    pending,
    processing,
    done,
    dead,
    maxDepth: config.ingestQueueMaxDepth,
  };
}

export async function enqueueIngestionJob(db: DbInstance, batchId: string): Promise<string> {
  const col = db.collection('ingestion_jobs');
  const depth = await col.countDocuments({ status: { $in: ['pending', 'processing'] } });
  if (depth >= config.ingestQueueMaxDepth) {
    throw Errors.queueFull();
  }

  const jobId = newId('job');
  const ts = nowIso();
  await col.updateOne(
    { batch_id: batchId },
    {
      $setOnInsert: {
        id: jobId,
        batch_id: batchId,
        status: 'pending',
        attempts: 0,
        max_attempts: config.ingestMaxRetries,
        next_run_at: Date.now(),
        locked_until: null,
        last_error: null,
        created_at: ts,
        updated_at: ts,
      },
    },
    { upsert: true }
  );
  return jobId;
}

export async function claimNextJob(db: DbInstance, leaseMs = 30_000): Promise<IngestionJobRow | null> {
  const now = Date.now();
  const col = db.collection<IngestionJobRow>('ingestion_jobs');
  const candidates = await col
    .find({
      $or: [
        { status: 'pending', next_run_at: { $lte: now } },
        { status: 'processing', locked_until: { $ne: null, $lt: now } },
      ],
    })
    .sort({ next_run_at: 1 })
    .limit(1)
    .toArray();

  const candidate = candidates[0];
  if (!candidate) return null;

  const res = await col.updateOne(
    {
      id: candidate.id,
      $or: [
        { status: 'pending', next_run_at: { $lte: now } },
        { status: 'processing', locked_until: { $lt: now } },
      ],
    },
    {
      $set: { status: 'processing', locked_until: now + leaseMs, updated_at: nowIso() },
      $inc: { attempts: 1 },
    }
  );

  if (res.modifiedCount === 0) return null;
  return {
    ...candidate,
    attempts: candidate.attempts + 1,
    status: 'processing',
    locked_until: now + leaseMs,
  };
}

export async function markJobDone(db: DbInstance, jobId: string): Promise<void> {
  await db.collection('ingestion_jobs').updateOne(
    { id: jobId },
    { $set: { status: 'done', locked_until: null, last_error: null, updated_at: nowIso() } }
  );
}

export async function markJobFailed(db: DbInstance, job: IngestionJobRow, errMessage: string): Promise<void> {
  const safeErr = errMessage.slice(0, 500);
  if (job.attempts >= job.max_attempts) {
    await db.collection('ingestion_jobs').updateOne(
      { id: job.id },
      { $set: { status: 'dead', locked_until: null, last_error: safeErr, updated_at: nowIso() } }
    );
  } else {
    const baseMs = Math.min(1000 * Math.pow(2, job.attempts), 60_000);
    const jitterMs = Math.floor(Math.random() * 500);
    await db.collection('ingestion_jobs').updateOne(
      { id: job.id },
      {
        $set: {
          status: 'pending',
          locked_until: null,
          next_run_at: Date.now() + baseMs + jitterMs,
          last_error: safeErr,
          updated_at: nowIso(),
        },
      }
    );
  }
}
