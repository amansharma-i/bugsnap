import { z } from 'zod';
import {
  BUG_SEVERITIES,
  BUG_STATUSES,
  EVENT_TYPES,
  LIMITS,
  RECORDING_STATUSES,
  ROLES,
} from './constants.js';

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/[0-9]/, 'Password must contain a number');

export const slugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and single hyphens');

export const registerSchema = z.object({
  email: z.string().email().max(254).transform((v) => v.toLowerCase().trim()),
  password: passwordSchema,
  name: z.string().min(2).max(80).trim(),
  organizationName: z.string().min(2).max(80).trim().optional(),
  recaptchaToken: z.string().max(4096).optional(),
}).strict();

export const loginSchema = z.object({
  email: z.string().email().max(254).transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1).max(128),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
  recaptchaToken: z.string().max(4096).optional(),
}).strict();

export const THEME_PREFERENCES = ['spatial-light', 'spatial-dark', 'linear-obsidian', 'cyber-amber', 'system', 'dark-neo', 'light-neo', 'midnight'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const updateProfileSchema = z.object({
  name: z.string().min(2).max(80).trim().optional(),
  bio: z.string().max(280).trim().optional(),
  avatarUrl: z
    .string()
    .max(512)
    .refine(
      (v) => v === '' || v.startsWith('/api/v1/avatars/') || /^https:\/\/[^\s]+$/i.test(v),
      'Avatar URL must be a valid HTTPS URL or uploaded avatar path'
    )
    .optional(),
  themePreference: z.enum(THEME_PREFERENCES).optional(),
  soundEnabled: z.boolean().optional(),
  shortcutsEnabled: z.boolean().optional(),
  emailNotifications: z.boolean().optional(),
}).strict();

export const newsletterSubscribeSchema = z.object({
  email: z.string().email().max(254).transform((v) => v.toLowerCase().trim()),
  recaptchaToken: z.string().max(4096).optional(),
}).strict();

export const uploadAvatarSchema = z.object({
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  contentBase64: z.string().min(16).max(3 * 1024 * 1024),
}).strict();

export const mfaVerifySchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code'),
}).strict();

export const verifyEmailSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
}).strict();

export const passwordResetRequestSchema = z.object({
  email: z.string().email().max(254).transform((v) => v.toLowerCase().trim()),
  recaptchaToken: z.string().max(4096).optional(),
}).strict();

export const passwordResetConfirmSchema = z.object({
  token: z.string().min(24).max(200),
  newPassword: passwordSchema,
}).strict();

const orgLogoUrlSchema = z
  .string()
  .max(512)
  .refine(
    (v) => v === '' || v.startsWith('/api/v1/org-logos/') || /^https:\/\/[^\s]+$/i.test(v),
    'Logo URL must be a valid HTTPS URL or uploaded logo path'
  );

export const createOrgSchema = z.object({
  name: z.string().min(2).max(80).trim(),
  slug: slugSchema.optional(),
  logoUrl: orgLogoUrlSchema.optional(),
}).strict();

export const updateOrgSchema = z.object({
  name: z.string().min(2).max(80).trim().optional(),
  logoUrl: orgLogoUrlSchema.optional(),
}).strict();

export const inviteMemberSchema = z.object({
  email: z.string().email().max(254).transform((v) => v.toLowerCase().trim()),
  role: z.enum(['admin', 'developer', 'viewer']),
}).strict();

export const updateMemberRoleSchema = z.object({
  role: z.enum(ROLES),
}).strict();

export const createProjectSchema = z.object({
  name: z.string().min(2).max(80).trim(),
  slug: slugSchema.optional(),
  description: z.string().max(400).trim().optional(),
  retentionDays: z.number().int().min(1).max(365).default(30),
  samplingRate: z.number().min(0.01).max(1).default(1),
  allowedOrigins: z.array(z.string().url().max(255)).max(20).optional(),
}).strict();

export const updateProjectSchema = z.object({
  name: z.string().min(2).max(80).trim().optional(),
  description: z.string().max(400).trim().optional(),
  retentionDays: z.number().int().min(1).max(365).optional(),
  samplingRate: z.number().min(0.01).max(1).optional(),
  status: z.enum(['active', 'paused', 'archived']).optional(),
}).strict();

export const createWebsiteSchema = z.object({
  name: z.string().min(2).max(80).trim(),
  origin: z.string().url().max(255),
  environment: z.enum(['production', 'staging', 'development']).default('production'),
}).strict();

export const createApiKeySchema = z.object({
  name: z.string().min(2).max(80).trim(),
  scopes: z.array(z.enum(['ingest', 'read'])).min(1).default(['ingest']),
  expiresInDays: z.number().int().min(1).max(365).optional(),
}).strict();

export const domNodeSchema: z.ZodType<unknown> = z.lazy(() =>
  z.object({
    tag: z.string().max(40),
    attrs: z.record(z.string().max(64), z.string().max(500)).optional(),
    text: z.string().max(2000).optional(),
    masked: z.boolean().optional(),
    children: z.array(domNodeSchema).max(200).optional(),
  }).strict()
);

export const recordingEventSchema = z.object({
  eventId: z.string().min(4).max(80),
  type: z.enum(EVENT_TYPES),
  timestamp: z.number().int().nonnegative(),
  url: z.string().max(1024).optional(),
  level: z.enum(['info', 'warn', 'error', 'debug']).optional(),
  message: z.string().max(4000).optional(),
  stack: z.string().max(8000).optional(),
  selector: z.string().max(512).optional(),
  x: z.number().min(-10000).max(20000).optional(),
  y: z.number().min(-10000).max(20000).optional(),
  viewportWidth: z.number().int().min(0).max(10000).optional(),
  viewportHeight: z.number().int().min(0).max(10000).optional(),
  data: z.record(z.string().max(80), z.unknown()).optional(),
});

export const ingestBatchSchema = z.object({
  sessionId: z.string().min(8).max(96).regex(/^[A-Za-z0-9_-]+$/),
  idempotencyKey: z.string().min(8).max(128).regex(/^[A-Za-z0-9_.:-]+$/),
  sequenceNumber: z.number().int().nonnegative().max(100000),
  consentGranted: z.literal(true, {
    errorMap: () => ({ message: 'Explicit consentGranted=true is required to ingest recordings' }),
  }),
  consentPolicyVersion: z.string().min(1).max(32).default('1.0'),
  source: z.enum(['sdk', 'extension', 'demo']).default('sdk'),
  startedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative().optional(),
  status: z.enum(['active', 'paused', 'completed']).default('active'),
  pageUrl: z.string().max(1024),
  pageTitle: z.string().max(256).optional(),
  userAgent: z.string().max(512).optional(),
  viewportWidth: z.number().int().min(0).max(10000).default(1280),
  viewportHeight: z.number().int().min(0).max(10000).default(720),
  sessionTags: z.array(z.string().max(40)).max(12).optional(),
  events: z.array(recordingEventSchema).min(1).max(LIMITS.MAX_EVENTS_PER_BATCH),
}).strict();

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(LIMITS.MAX_PAGE_SIZE).default(LIMITS.DEFAULT_PAGE_SIZE),
  search: z.string().max(120).trim().optional(),
});

export const recordingsQuerySchema = paginationQuerySchema.extend({
  projectId: z.string().max(80).optional(),
  status: z.enum(RECORDING_STATUSES).optional(),
  hasErrors: z.enum(['true', 'false']).optional(),
  source: z.enum(['sdk', 'extension', 'demo']).optional(),
});

export const createBugReportSchema = z.object({
  projectId: z.string().min(4).max(80),
  recordingId: z.string().min(4).max(80).optional().nullable(),
  title: z.string().min(3).max(160).trim(),
  description: z.string().min(3).max(5000).trim(),
  severity: z.enum(BUG_SEVERITIES).default('medium'),
  reproductionSteps: z.string().max(4000).trim().default(''),
  expectedBehavior: z.string().max(2000).trim().default(''),
  actualBehavior: z.string().max(2000).trim().default(''),
  assigneeId: z.string().max(80).optional().nullable(),
  errorTimestampMs: z.number().int().nonnegative().optional().nullable(),
  tags: z.array(z.string().max(32)).max(10).optional(),
}).strict();

export const updateBugReportSchema = z.object({
  title: z.string().min(3).max(160).trim().optional(),
  description: z.string().min(3).max(5000).trim().optional(),
  severity: z.enum(BUG_SEVERITIES).optional(),
  status: z.enum(BUG_STATUSES).optional(),
  reproductionSteps: z.string().max(4000).trim().optional(),
  expectedBehavior: z.string().max(2000).trim().optional(),
  actualBehavior: z.string().max(2000).trim().optional(),
  assigneeId: z.string().max(80).optional().nullable(),
  tags: z.array(z.string().max(32)).max(10).optional(),
}).strict();

export const createCommentSchema = z.object({
  body: z.string().min(1).max(3000).trim(),
}).strict();

export const bugsQuerySchema = paginationQuerySchema.extend({
  projectId: z.string().max(80).optional(),
  status: z.enum(BUG_STATUSES).optional(),
  severity: z.enum(BUG_SEVERITIES).optional(),
  assigneeId: z.string().max(80).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type IngestBatchInput = z.infer<typeof ingestBatchSchema>;
export type RecordingEventInput = z.infer<typeof recordingEventSchema>;
export type CreateBugReportInput = z.infer<typeof createBugReportSchema>;
export type UpdateBugReportInput = z.infer<typeof updateBugReportSchema>;
