import { FastifyInstance } from 'fastify';
import { config } from '../config.js';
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
    let dbOk = false;
    try {
      await db.collection('organizations').countDocuments({});
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const storageOk = await objectStorage.healthCheck();
    const ready = dbOk && storageOk;
    return reply.status(ready ? 200 : 503).send({
      ok: ready,
      data: {
        status: ready ? 'ready' : 'degraded',
        checks: { database: dbOk ? 'up' : 'down', objectStorage: storageOk ? 'up' : 'down' },
        queue: await getQueueStats(db),
      },
      requestId: reply.request.id,
    });
  });

  app.get('/api/v1/system/status', async (_request, reply) => {
    const db = getDb();
    let dbOk = false;
    try {
      await db.collection('organizations').countDocuments({});
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const storageOk = await objectStorage.healthCheck();
    return ok(reply, {
      status: dbOk && storageOk ? 'operational' : 'degraded',
      database: {
        status: dbOk ? 'operational' : 'degraded',
        engine: config.mongodbUri ? 'mongodb' : 'mongodb-memory',
      },
      storage: {
        status: storageOk ? 'operational' : 'degraded',
        driver: process.env.S3_BUCKET ? 's3' : 'local-content-addressed',
      },
      queue: await getQueueStats(db),
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });
}
