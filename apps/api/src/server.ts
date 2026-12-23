import crypto from 'node:crypto';
import Fastify, { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import websocket from '@fastify/websocket';
import { Errors } from '@bugsnap/shared';
import { config } from './config.js';
import { getDb, nowIso } from './db/database.js';
import { logger } from './logger.js';
import { globalErrorHandler } from './middleware/errorHandler.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { authRoutes } from './routes/auth.js';
import { bugRoutes } from './routes/bugs.js';
import { downloadRoutes } from './routes/downloads.js';
import { healthRoutes } from './routes/health.js';
import { ingestRoutes } from './routes/ingest.js';
import { newsletterRoutes } from './routes/newsletter.js';
import { orgRoutes } from './routes/orgs.js';
import { projectRoutes } from './routes/projects.js';
import { recordingRoutes } from './routes/recordings.js';
import { verifyAccessToken } from './services/crypto.js';
import { registerOrgSocket } from './ws.js';

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    trustProxy: true,
    bodyLimit: 1024 * 1024,
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      if (typeof incoming === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(incoming)) {
        return incoming;
      }
      return `req_${crypto.randomBytes(8).toString('hex')}`;
    },
  });

  app.setErrorHandler(globalErrorHandler);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
  });

  await app.register(cookie);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (config.webOrigins.includes(origin) || origin.startsWith('chrome-extension://')) {
        return cb(null, true);
      }
      // Ingestion endpoint handles project-specific authorized origin verification
      return cb(null, true);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Bugsnap-Key',
      'X-Idempotency-Key',
      'X-Organization-Id',
      'X-Request-Id',
    ],
  });

  await app.register(websocket);

  // Attach request ID header & structured access log
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
    // Strict CSRF origin check for cookie-authenticated state-changing non-ingest requests
    if (
      !config.isTest &&
      ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method) &&
      !request.url.startsWith('/api/v1/ingest/') &&
      request.cookies?.bugsnap_at &&
      !request.headers.authorization &&
      request.headers.origin
    ) {
      const origin = request.headers.origin;
      if (!config.webOrigins.includes(origin)) {
        throw Errors.forbidden('Cross-site request origin denied');
      }
    }
  });

  app.addHook('onResponse', async (request, reply) => {
    if (request.url === '/health') return;
    logger.info('http_request', {
      requestId: request.id,
      method: request.method,
      path: request.url.split('?')[0],
      statusCode: reply.statusCode,
      durationMs: Math.round(reply.elapsedTime),
    });
  });

  // Global sliding-window limiter
  const globalLimiter = createRateLimiter('global', config.rateLimitGlobalMax);
  app.addHook('preHandler', async (request, reply) => {
    if (request.url === '/health' || request.url === '/ready' || request.url.startsWith('/api/v1/ingest/')) {
      return;
    }
    await globalLimiter(request, reply);
  });

  // Register routes
  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(orgRoutes);
  await app.register(projectRoutes);
  await app.register(ingestRoutes);
  await app.register(recordingRoutes);
  await app.register(bugRoutes);
  await app.register(downloadRoutes);
  await app.register(newsletterRoutes);

  // Authenticated WebSocket endpoint for live dashboard updates
  app.get('/ws/live', { websocket: true }, async (socket, request) => {
    const query = request.query as { token?: string; orgId?: string };
    const token = query.token ?? request.cookies?.bugsnap_at;
    if (!token) {
      socket.close(4001, 'Unauthorized');
      return;
    }
    const payload = verifyAccessToken(token);
    if (!payload) {
      socket.close(4001, 'Invalid token');
      return;
    }
    const db = getDb();
    const session = (await db.collection('auth_sessions').findOne({
      id: payload.sid,
      user_id: payload.sub,
      revoked_at: null,
      expires_at: { $gt: nowIso() },
    })) as { id: string } | null;
    if (!session) {
      socket.close(4001, 'Session expired');
      return;
    }
    const membership = query.orgId
      ? ((await db.collection('memberships').findOne({
          user_id: payload.sub,
          organization_id: query.orgId,
        })) as { organization_id: string } | null)
      : ((
          await db
            .collection('memberships')
            .find({ user_id: payload.sub })
            .sort({ created_at: 1 })
            .limit(1)
            .toArray()
        )[0] as { organization_id: string } | undefined);
    if (!membership) {
      socket.close(4003, 'Forbidden');
      return;
    }
    registerOrgSocket(membership.organization_id, socket);
    socket.send(JSON.stringify({ type: 'connected', organizationId: membership.organization_id }));
  });

  return app;
}
