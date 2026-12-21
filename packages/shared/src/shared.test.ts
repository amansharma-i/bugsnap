import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasPermission,
  canManageRole,
  redactText,
  redactObject,
  sanitizeUrlForTelemetry,
  normalizeOrigin,
  ingestBatchSchema,
  passwordSchema,
} from './index.js';

test('RBAC enforces least privilege per role', () => {
  assert.equal(hasPermission('owner', 'org:delete'), true);
  assert.equal(hasPermission('admin', 'org:delete'), false);
  assert.equal(hasPermission('admin', 'apikeys:manage'), true);
  assert.equal(hasPermission('developer', 'apikeys:manage'), false);
  assert.equal(hasPermission('developer', 'bugs:create'), true);
  assert.equal(hasPermission('viewer', 'bugs:create'), false);
  assert.equal(hasPermission('viewer', 'recordings:read'), true);
  assert.equal(canManageRole('admin', 'owner'), false);
  assert.equal(canManageRole('admin', 'developer'), true);
  assert.equal(canManageRole('owner', 'admin'), true);
});

test('redactText masks JWTs, Bearer tokens, API keys, SSNs, and Luhn-valid cards', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  const text = `Auth: Bearer mysecretjwt123456 token=${jwt} card=4111 1111 1111 1111 ssn=123-45-6789 email=dev@example.com`;
  const clean = redactText(text);
  assert.equal(clean.includes(jwt), false);
  assert.equal(clean.includes('mysecretjwt123456'), false);
  assert.equal(clean.includes('4111 1111 1111 1111'), false);
  assert.equal(clean.includes('123-45-6789'), false);
  assert.equal(clean.includes('dev@example.com'), false);
  assert.match(clean, /\[REDACTED_TOKEN\]/);
  assert.match(clean, /\[REDACTED_CARD\]/);
  assert.match(clean, /\[REDACTED_SSN\]/);
  assert.match(clean, /\[REDACTED_EMAIL\]/);
});

test('redactObject removes sensitive keys deeply and handles circular refs', () => {
  const obj: Record<string, unknown> = {
    action: 'checkout',
    nested: { password: 'SuperSecretPassword1!', api_key: 'bsk_live_12345678901234567890' },
  };
  obj.self = obj;
  const redacted = redactObject(obj) as Record<string, unknown>;
  assert.equal(redacted.action, 'checkout');
  const nested = redacted.nested as Record<string, unknown>;
  assert.equal(nested.password, '[REDACTED]');
  assert.equal(nested.api_key, '[REDACTED]');
  assert.equal(redacted.self, '[CIRCULAR]');
});

test('sanitizeUrlForTelemetry redacts sensitive query params and hash tokens', () => {
  const url = 'https://app.example.com/reset?token=secret123&tab=security#access_token=abc';
  const clean = sanitizeUrlForTelemetry(url);
  assert.equal(clean.includes('secret123'), false);
  assert.equal(clean.includes('abc'), false);
  assert.match(clean, /tab=security/);
});

test('normalizeOrigin allows only http/https origins', () => {
  assert.equal(normalizeOrigin('https://App.Example.com/dashboard?x=1'), 'https://app.example.com');
  assert.equal(normalizeOrigin('javascript:alert(1)'), null);
  assert.equal(normalizeOrigin('file:///etc/passwd'), null);
});

test('ingestBatchSchema rejects missing explicit consent', () => {
  const res = ingestBatchSchema.safeParse({
    sessionId: 'sess_12345678',
    idempotencyKey: 'sess_12345678:0:abc',
    sequenceNumber: 0,
    consentGranted: false,
    startedAt: Date.now(),
    pageUrl: 'https://example.com',
    events: [{ eventId: 'evt_1', type: 'meta', timestamp: Date.now() }],
  });
  assert.equal(res.success, false);
});

test('passwordSchema enforces strong passwords', () => {
  assert.equal(passwordSchema.safeParse('short').success, false);
  assert.equal(passwordSchema.safeParse('alllowercase1234').success, false);
  assert.equal(passwordSchema.safeParse('StrongPass123!').success, true);
});
