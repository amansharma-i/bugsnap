import { config } from './config.js';
import { closeDb, connectDatabase } from './db/database.js';
import { logger } from './logger.js';
import { buildServer } from './server.js';
import { IngestionWorker } from './services/worker.js';

async function main() {
  const db = await connectDatabase();
  const worker = new IngestionWorker(db, 400);
  const app = await buildServer();

  worker.start();

  const shutdown = async (signal: string) => {
    logger.info('Shutting down gracefully', { signal });
    worker.stop();
    await app.close();
    await closeDb();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
  logger.info('BugSnap API server listening', {
    url: `http://${config.host}:${config.port}`,
    env: config.nodeEnv,
    integrations: {
      googleOAuth: Boolean(config.googleClientId && config.googleClientSecret),
      recaptchaV2: Boolean(config.recaptchaSecretKey),
      resendEmail: Boolean(config.resendApiKey),
    },
  });
}

main().catch((err) => {
  logger.error('Fatal startup error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
