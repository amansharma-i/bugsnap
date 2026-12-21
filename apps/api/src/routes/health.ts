import { FastifyInstance } from 'fastify';
import { getDb } from '../db/database.js';
import { ok } from '../middleware/errorHandler.js';
import { getQueueStats } from '../services/queue.js';
import { objectStorage } from '../services/storage.js';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (_request, reply) => {
    return ok(reply, { status: 'healthy', service: 'bugsnap-api', uptimeSeconds: Math.round(process.uptime()) });
  });

  app.get('/ready', async (_request, reply) => {
    const db = getDb();
    const dbOk = Boolean(db.prepare('SELECT 1 as ok').get());
    const storageOk = await objectStorage.healthCheck();
    const ready = dbOk && storageOk;
    return reply.status(ready ? 200 : 503).send({
      ok: ready,
      data: {
        status: ready ? 'ready' : 'degraded',
        checks: { database: dbOk ? 'up' : 'down', objectStorage: storageOk ? 'up' : 'down' },
        queue: getQueueStats(db),
      },
      requestId: reply.request.id,
    });
  });

  app.get('/api/v1/system/status', async (_request, reply) => {
    const db = getDb();
    const dbOk = Boolean(db.prepare('SELECT 1 as ok').get());
    const storageOk = await objectStorage.healthCheck();
    return ok(reply, {
      status: dbOk && storageOk ? 'operational' : 'degraded',
      database: { status: dbOk ? 'operational' : 'degraded', engine: process.env.DATABASE_URL ? 'postgresql' : 'sqlite-wal' },
      storage: { status: storageOk ? 'operational' : 'degraded', driver: process.env.S3_BUCKET ? 's3' : 'local-content-addressed' },
      queue: getQueueStats(db),
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });
}
