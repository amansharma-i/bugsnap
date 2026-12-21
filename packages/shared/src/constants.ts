export const ROLES = ['owner', 'admin', 'developer', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const RECORDING_STATUSES = ['active', 'paused', 'completed', 'processing', 'failed', 'expired'] as const;
export type RecordingStatus = (typeof RECORDING_STATUSES)[number];

export const BUG_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export type BugSeverity = (typeof BUG_SEVERITIES)[number];

export const BUG_STATUSES = ['open', 'investigating', 'in_progress', 'resolved', 'closed', 'wont_fix'] as const;
export type BugStatus = (typeof BUG_STATUSES)[number];

export const EVENT_TYPES = [
  'meta',
  'full_snapshot',
  'incremental_mutation',
  'click',
  'input_masked',
  'scroll',
  'navigation',
  'console_log',
  'console_warn',
  'console_error',
  'runtime_error',
  'unhandled_rejection',
  'network_meta',
  'custom',
] as const;
export type ReplayEventType = (typeof EVENT_TYPES)[number];

export const LIMITS = {
  MAX_BATCH_BYTES: 1024 * 1024, // 1 MiB
  MAX_EVENTS_PER_BATCH: 250,
  MAX_EVENT_PAYLOAD_BYTES: 256 * 1024, // 256 KiB per event
  MAX_SESSION_DURATION_MS: 4 * 60 * 60 * 1000, // 4 hours
  MAX_ATTACHMENT_BYTES: 5 * 1024 * 1024, // 5 MiB
  MAX_PAGE_SIZE: 100,
  DEFAULT_PAGE_SIZE: 25,
  SDK_MAX_BUFFER_EVENTS: 1000,
  SDK_MAX_BUFFER_BYTES: 2 * 1024 * 1024,
  ALLOWED_ATTACHMENT_MIMES: [
    'image/png',
    'image/jpeg',
    'image/webp',
    'text/plain',
    'application/json',
    'application/pdf',
  ] as const,
} as const;

export const ERROR_CODES = {
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  QUEUE_FULL: 'QUEUE_FULL',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  ORIGIN_NOT_AUTHORIZED: 'ORIGIN_NOT_AUTHORIZED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  MFA_REQUIRED: 'MFA_REQUIRED',
  MFA_INVALID: 'MFA_INVALID',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const SENSITIVE_FIELD_NAMES = [
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'authorization',
  'api_key',
  'apikey',
  'x-api-key',
  'credit_card',
  'card_number',
  'cardnumber',
  'cc-number',
  'cc-csc',
  'cvv',
  'cvc',
  'ssn',
  'sin',
  'routing_number',
  'account_number',
  'iban',
  'private_key',
  'cookie',
  'set-cookie',
] as const;
