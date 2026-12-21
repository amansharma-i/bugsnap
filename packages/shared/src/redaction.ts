import { SENSITIVE_FIELD_NAMES } from './constants.js';

const MASK = '[REDACTED]';

// Regex patterns for common secrets, JWTs, bearer tokens, credit cards, SSNs, and email addresses
const JWT_REGEX = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const BEARER_REGEX = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]{8,}=*/gi;
const API_KEY_REGEX = /\b(bsk_(?:live|test)_[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/g;
const CARD_CANDIDATE_REGEX = /\b(?:\d[ -]*?){13,19}\b/g;
const SSN_REGEX = /\b\d{3}-\d{2}-\d{4}\b/g;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

const SENSITIVE_KEY_SET = new Set<string>(SENSITIVE_FIELD_NAMES);

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (Number.isNaN(digit)) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return digits.length >= 13 && digits.length <= 19 && sum % 10 === 0;
}

export function isSensitiveFieldName(name: string | null | undefined): boolean {
  if (!name) return false;
  const lower = name.toLowerCase().trim().replace(/[\s]+/g, '_');
  if (SENSITIVE_KEY_SET.has(lower)) return true;
  for (const sensitive of SENSITIVE_FIELD_NAMES) {
    if (lower.includes(sensitive)) return true;
  }
  return false;
}

export function redactText(input: string, opts?: { maskEmails?: boolean }): string {
  if (!input) return input;
  let output = input
    .replace(JWT_REGEX, '[REDACTED_JWT]')
    .replace(BEARER_REGEX, '$1 [REDACTED_TOKEN]')
    .replace(API_KEY_REGEX, '[REDACTED_KEY]')
    .replace(SSN_REGEX, '[REDACTED_SSN]')
    .replace(CARD_CANDIDATE_REGEX, (match) => {
      const digits = match.replace(/[^\d]/g, '');
      if (passesLuhn(digits)) {
        return '[REDACTED_CARD]';
      }
      return match;
    });

  if (opts?.maskEmails !== false) {
    output = output.replace(EMAIL_REGEX, '[REDACTED_EMAIL]');
  }
  return output;
}

export function redactObject<T>(
  value: T,
  depth = 0,
  seen = new WeakSet<object>()
): T {
  if (depth > 8 || value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return redactText(value) as T;
  }

  if (typeof value !== 'object') {
    return value;
  }

  if (seen.has(value as object)) {
    return '[CIRCULAR]' as T;
  }
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, depth + 1, seen)) as T;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveFieldName(k)) {
      out[k] = MASK;
    } else {
      out[k] = redactObject(v, depth + 1, seen);
    }
  }
  return out as T;
}

export function sanitizeUrlForTelemetry(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const sensitiveParams = ['token', 'access_token', 'refresh_token', 'code', 'key', 'api_key', 'password', 'secret', 'session', 'auth', 'sig', 'signature'];
    for (const key of Array.from(u.searchParams.keys())) {
      if (sensitiveParams.some((s) => key.toLowerCase().includes(s))) {
        u.searchParams.set(key, '[REDACTED]');
      }
    }
    u.username = '';
    u.password = '';
    if (u.hash && /(token|access_token|id_token|code|secret)=/i.test(u.hash)) {
      u.hash = '#[REDACTED]';
    }
    return u.toString();
  } catch {
    return redactText(rawUrl);
  }
}

export function normalizeOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}
