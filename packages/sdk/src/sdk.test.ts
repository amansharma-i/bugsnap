import test from 'node:test';
import assert from 'node:assert/strict';
import { BugsnapRecorder } from './index.js';

test('SDK refuses to start without explicit consent', () => {
  let errMessage = '';
  const sdk = new BugsnapRecorder({
    endpoint: 'http://localhost:4000',
    apiKey: 'bsk_test_12345678901234567890',
    consentGranted: false,
    onError: (e) => {
      errMessage = e.message;
    },
  });
  const started = sdk.start();
  assert.equal(started, false);
  assert.equal(sdk.getState(), 'idle');
  assert.match(errMessage, /consent/i);
});

test('SDK redacts secrets/cards/emails at source and uploads idempotent batch', async () => {
  const capturedBodies: Array<Record<string, unknown>> = [];
  const mockFetch = async (_url: string | URL | Request, init?: RequestInit) => {
    capturedBodies.push(JSON.parse(String(init?.body)));
    return new Response(
      JSON.stringify({ ok: true, data: { batchId: 'b_1', sequenceNumber: 0, acceptedEvents: 2 } }),
      { status: 202, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const sdk = new BugsnapRecorder({
    endpoint: 'http://localhost:4000',
    apiKey: 'bsk_test_12345678901234567890',
    consentGranted: true,
    flushIntervalMs: 60_000,
    fetchImpl: mockFetch as typeof fetch,
  });

  assert.equal(sdk.start(), true);
  sdk.captureCustomEvent('checkout_failed', {
    password: 'MyPassword123!',
    card: '4111 1111 1111 1111',
    note: 'Contact alice@example.com with Bearer abcdefghijkl1234',
  });
  await sdk.stop({ flush: true });

  assert.equal(capturedBodies.length, 1);
  const body = capturedBodies[0]!;
  assert.equal(body.consentGranted, true);
  const bodyStr = JSON.stringify(body);
  assert.equal(bodyStr.includes('MyPassword123!'), false);
  assert.equal(bodyStr.includes('4111 1111 1111 1111'), false);
  assert.equal(bodyStr.includes('alice@example.com'), false);
  assert.equal(bodyStr.includes('abcdefghijkl1234'), false);
});

test('SDK retries transient 503 failures and succeeds on next attempt', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    if (calls === 1) {
      return new Response(JSON.stringify({ ok: false }), { status: 503 });
    }
    return new Response(
      JSON.stringify({ ok: true, data: { batchId: 'b_2', sequenceNumber: 0, acceptedEvents: 1 } }),
      { status: 202 }
    );
  };

  const sdk = new BugsnapRecorder({
    endpoint: 'http://localhost:4000',
    apiKey: 'bsk_test_12345678901234567890',
    consentGranted: true,
    flushIntervalMs: 60_000,
    maxRetries: 2,
    fetchImpl: mockFetch as typeof fetch,
  });

  sdk.start();
  await sdk.stop({ flush: true });
  assert.equal(calls, 2);
});

test('SDK revoking consent immediately clears buffers', () => {
  const sdk = new BugsnapRecorder({
    endpoint: 'http://localhost:4000',
    apiKey: 'bsk_test_12345678901234567890',
    consentGranted: true,
    flushIntervalMs: 60_000,
  });
  sdk.start();
  assert.ok(sdk.getBufferedCount() >= 1);
  sdk.setConsent(false);
  assert.equal(sdk.getBufferedCount(), 0);
  assert.equal(sdk.getState(), 'stopped');
});
