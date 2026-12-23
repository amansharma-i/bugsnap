import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/** Minimal zero-dependency .env / .env.local loader (never overrides already-set env vars) */
function loadEnvFiles(): void {
  // Never load developer real .env.local secrets during automated test runs
  const isRunningTests =
    process.env.NODE_ENV === 'test' ||
    process.execArgv.includes('--test') ||
    Boolean(process.env.NODE_TEST_CONTEXT);
  if (isRunningTests) return;
  const candidates = [
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '..', '..', '.env.local'),
    path.resolve(process.cwd(), '..', '..', '.env'),
  ];
  const seen = new Set<string>();
  for (const file of candidates) {
    if (seen.has(file) || !fs.existsSync(file)) continue;
    seen.add(file);
    try {
      const content = fs.readFileSync(file, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
        if (process.env[key] !== undefined && process.env[key] !== '') continue;
        let val = line.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        process.env[key] = val;
      }
    } catch {
      // ignore unreadable optional env file
    }
  }
}

loadEnvFiles();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  SQLITE_PATH: z.string().default(path.resolve(process.cwd(), 'data', 'bugsnap.db')),
  MONGODB_URI: z.string().optional(),
  MONGODB_DB_NAME: z.string().default('bugsnap'),
  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().min(16).optional(),
  JWT_REFRESH_PEPPER: z.string().min(16).optional(),
  SIGNED_URL_SECRET: z.string().min(16).optional(),
  ENCRYPTION_KEY: z.string().min(16).optional(),
  COOKIE_SECURE: z.string().optional(),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(3600).max(30 * 86400).default(7 * 86400),
  INGEST_QUEUE_MAX_DEPTH: z.coerce.number().int().min(10).max(100000).default(5000),
  INGEST_MAX_BATCH_BYTES: z.coerce.number().int().min(1024).max(5 * 1024 * 1024).default(1024 * 1024),
  INGEST_MAX_RETRIES: z.coerce.number().int().min(1).max(10).default(5),
  LOCAL_OBJECT_STORE_PATH: z.string().default(path.resolve(process.cwd(), 'data', 'objects')),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().min(10).default(300),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(5).default(30),
  RATE_LIMIT_INGEST_MAX: z.coerce.number().int().min(10).default(180),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  NEXT_PUBLIC_SITE_URL: z.string().default('http://localhost:3000'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL: z.string().optional(),
  RECAPTCHA_SECRET_KEY: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM_EMAIL: z.string().default('BugSnap <noreply@bugsnap.dev>'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid server configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;
const isProd = raw.NODE_ENV === 'production';

// Fail closed in production if secrets are missing
if (isProd) {
  const missing: string[] = [];
  if (!raw.JWT_ACCESS_SECRET) missing.push('JWT_ACCESS_SECRET');
  if (!raw.JWT_REFRESH_PEPPER) missing.push('JWT_REFRESH_PEPPER');
  if (!raw.SIGNED_URL_SECRET) missing.push('SIGNED_URL_SECRET');
  if (!raw.ENCRYPTION_KEY) missing.push('ENCRYPTION_KEY');
  if (missing.length > 0) {
    throw new Error(`Missing required production secrets: ${missing.join(', ')}`);
  }
}

// Deterministic ephemeral secrets for local dev/test restart stability derived from machine-independent dev salt
const devSecret = (label: string) =>
  crypto.createHash('sha256').update(`bugsnap-dev-only:${label}:${process.cwd()}`).digest('hex');

export const config = {
  nodeEnv: raw.NODE_ENV,
  isProd,
  isTest: raw.NODE_ENV === 'test',
  host: raw.API_HOST,
  port: raw.API_PORT,
  webOrigins: raw.WEB_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
  sqlitePath: raw.SQLITE_PATH,
  mongodbUri: raw.MONGODB_URI?.trim() || '',
  mongodbDbName: raw.MONGODB_DB_NAME || 'bugsnap',
  databaseUrl: raw.DATABASE_URL,
  redisUrl: raw.REDIS_URL,
  jwtAccessSecret: raw.JWT_ACCESS_SECRET ?? devSecret('access'),
  jwtRefreshPepper: raw.JWT_REFRESH_PEPPER ?? devSecret('refresh'),
  signedUrlSecret: raw.SIGNED_URL_SECRET ?? devSecret('signed-url'),
  encryptionKey: raw.ENCRYPTION_KEY ?? devSecret('mfa-enc'),
  cookieSecure: raw.COOKIE_SECURE ? raw.COOKIE_SECURE === 'true' : isProd,
  accessTokenTtlSeconds: raw.ACCESS_TOKEN_TTL_SECONDS,
  refreshTokenTtlSeconds: raw.REFRESH_TOKEN_TTL_SECONDS,
  ingestQueueMaxDepth: raw.INGEST_QUEUE_MAX_DEPTH,
  ingestMaxBatchBytes: raw.INGEST_MAX_BATCH_BYTES,
  ingestMaxRetries: raw.INGEST_MAX_RETRIES,
  objectStorePath: raw.LOCAL_OBJECT_STORE_PATH,
  rateLimitGlobalMax: raw.RATE_LIMIT_GLOBAL_MAX,
  rateLimitAuthMax: raw.RATE_LIMIT_AUTH_MAX,
  rateLimitIngestMax: raw.RATE_LIMIT_INGEST_MAX,
  rateLimitWindowMs: raw.RATE_LIMIT_WINDOW_MS,
  logLevel: raw.LOG_LEVEL,
  siteUrl: (raw.NEXT_PUBLIC_SITE_URL || raw.WEB_ORIGIN.split(',')[0] || 'http://localhost:3000').replace(/\/+$/, ''),
  googleClientId: raw.GOOGLE_CLIENT_ID || '',
  googleClientSecret: raw.GOOGLE_CLIENT_SECRET || '',
  googleCallbackUrl:
    raw.GOOGLE_CALLBACK_URL || `http://${raw.API_HOST}:${raw.API_PORT}/api/v1/auth/google/callback`,
  recaptchaSecretKey: raw.RECAPTCHA_SECRET_KEY || '',
  resendApiKey: raw.RESEND_API_KEY || '',
  resendFromEmail: raw.RESEND_FROM_EMAIL || 'BugSnap <noreply@bugsnap.dev>',
} as const;
