import React from 'react';
import { DocsShell, CodeBlock } from '@/components/DocsShell';

export const metadata = {
  title: 'Self-hosting & Docker',
  description: 'Run BugSnap in production with PostgreSQL 16, Redis 7, and MinIO or S3-compatible object storage.',
};

export default function SelfHostingDocsPage() {
  const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/+$/, '');
  return (
    <DocsShell
      title="Self-hosting & Docker"
      description="Scale BugSnap horizontally using PostgreSQL 16, Redis 7, S3-compatible storage, and strict TLS."
    >
      <div className="flex flex-wrap gap-3">
        <a href={`${apiBase}/api/v1/downloads/docker-compose`} className="neo-btn-secondary h-9 px-4 text-[13px]">Download docker-compose.yml</a>
        <a href={`${apiBase}/api/v1/downloads/postgres-schema`} className="neo-btn-secondary h-9 px-4 text-[13px]">Download schema.postgres.sql</a>
        <a href={`${apiBase}/api/v1/downloads/env-example`} className="neo-btn-secondary h-9 px-4 text-[13px]">Download .env.example</a>
      </div>

      <CodeBlock
        label="production-start.sh"
        code={`# 1. Start PostgreSQL 16, Redis 7 & MinIO
docker compose up -d

# 2. Configure .env with strong random secrets (64-hex each)
#    Set NODE_ENV=production, COOKIE_SECURE=true, DATABASE_URL, REDIS_URL, RESEND_API_KEY

# 3. Build and run API + Web
npm install
npm run build
npm run start -w @bugsnap/api
npm run start -w @bugsnap/web`}
      />
    </DocsShell>
  );
}
