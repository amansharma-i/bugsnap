import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { FastifyInstance } from 'fastify';
import { Errors } from '@bugsnap/shared';
import { ok } from '../middleware/errorHandler.js';

interface ArtifactDef {
  id: string;
  filename: string;
  title: string;
  version: string;
  category: 'sdk' | 'extension' | 'infra';
  description: string;
  mimeType: string;
}

const ARTIFACTS: ArtifactDef[] = [
  {
    id: 'sdk-zip',
    filename: 'bugsnap-sdk-v1.0.0.zip',
    title: '@bugsnap/sdk (compiled TypeScript + ESM)',
    version: '1.0.0',
    category: 'sdk',
    description: 'Consent-aware recording SDK with source-level PII masking, batching, offline retry buffer, and .d.ts types.',
    mimeType: 'application/zip',
  },
  {
    id: 'shared-zip',
    filename: 'bugsnap-shared-v1.0.0.zip',
    title: '@bugsnap/shared (Zod schemas, RBAC & redaction)',
    version: '1.0.0',
    category: 'sdk',
    description: 'Shared validation schemas, Luhn/JWT/token redaction helpers, and RBAC permission matrix.',
    mimeType: 'application/zip',
  },
  {
    id: 'extension-zip',
    filename: 'bugsnap-extension-mv3-v1.0.0.zip',
    title: 'BugSnap Browser Extension (Manifest V3)',
    version: '1.0.0',
    category: 'extension',
    description: 'Unpacked Chrome/Edge/Brave MV3 extension with minimal permissions (activeTab, storage, scripting).',
    mimeType: 'application/zip',
  },
  {
    id: 'postgres-schema',
    filename: 'schema.postgres.sql',
    title: 'PostgreSQL 16 Production Schema',
    version: '1.0.0',
    category: 'infra',
    description: 'Complete normalized SQL schema with foreign keys, tenant indexes, audit logs, and queue tables.',
    mimeType: 'text/plain; charset=utf-8',
  },
  {
    id: 'docker-compose',
    filename: 'docker-compose.yml',
    title: 'Docker Compose Stack (Postgres + Redis + MinIO)',
    version: '1.0.0',
    category: 'infra',
    description: 'Ready-to-run self-hosting stack with PostgreSQL 16, Redis 7, and S3-compatible MinIO storage.',
    mimeType: 'text/yaml; charset=utf-8',
  },
  {
    id: 'env-example',
    filename: '.env.example',
    title: 'Environment Configuration Template',
    version: '1.0.0',
    category: 'infra',
    description: 'Complete .env template covering database, secrets, Google OAuth, reCAPTCHA v2, and Resend email.',
    mimeType: 'text/plain; charset=utf-8',
  },
];

function getDownloadsDir(): string {
  const local = path.resolve(process.cwd(), 'data', 'downloads');
  if (fsSync.existsSync(local)) return local;
  return path.resolve(process.cwd(), 'apps', 'api', 'data', 'downloads');
}

export async function downloadRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/downloads/info', async (_request, reply) => {
    const dir = getDownloadsDir();
    const list = await Promise.all(
      ARTIFACTS.map(async (art) => {
        const full = path.join(dir, art.filename);
        try {
          const buf = await fs.readFile(full);
          const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
          return {
            ...art,
            available: true,
            byteSize: buf.byteLength,
            sha256,
            downloadUrl: `/api/v1/downloads/${art.id}`,
          };
        } catch {
          return {
            ...art,
            available: false,
            byteSize: 0,
            sha256: null,
            downloadUrl: `/api/v1/downloads/${art.id}`,
          };
        }
      })
    );
    return ok(reply, { artifacts: list });
  });

  app.get('/api/v1/downloads/:artifactId', async (request, reply) => {
    const { artifactId } = request.params as { artifactId: string };
    const art = ARTIFACTS.find((a) => a.id === artifactId);
    if (!art) throw Errors.notFound('Download artifact not found');

    const full = path.join(getDownloadsDir(), art.filename);
    try {
      const buf = await fs.readFile(full);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      return reply
        .header('Content-Type', art.mimeType)
        .header('Content-Disposition', `attachment; filename="${art.filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .header('X-Checksum-Sha256', sha256)
        .header('Cache-Control', 'public, max-age=300')
        .send(buf);
    } catch {
      throw Errors.notFound('Artifact bundle is not built yet');
    }
  });
}
