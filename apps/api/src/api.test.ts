import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';

import { createDatabase, setDbForTest } from './db/database.js';
import { buildServer } from './server.js';
import { drainAllPendingJobs } from './services/worker.js';
import { computeTotpCode } from './services/crypto.js';

async function setupApp() {
  const db = createDatabase(':memory:');
  setDbForTest(db);
  const app = await buildServer();
  await app.ready();
  return { app, db };
}

test('Auth, MFA, rotating refresh token & reuse detection work end-to-end', async () => {
  const { app } = await setupApp();
  try {
    // 1. Register user A
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'alice@bugsnap.test',
        password: 'StrongPassword123!',
        name: 'Alice Dev',
        organizationName: 'Alice Org',
      },
    });
    assert.equal(reg.statusCode, 201);
    const regBody = reg.json() as {
      ok: boolean;
      data: { accessToken: string; organizations: Array<{ id: string }> };
    };
    assert.equal(regBody.ok, true);
    const accessToken = regBody.data.accessToken;
    const setCookieHeader = reg.headers['set-cookie'];
    const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader ?? ''];
    const rtCookie = cookies.find((c) => c.startsWith('bugsnap_rt='))?.split(';')[0] ?? '';
    assert.ok(rtCookie.startsWith('bugsnap_rt='));

    // 2. Refresh rotates refresh token
    const ref1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: rtCookie },
    });
    assert.equal(ref1.statusCode, 200);

    // 3. Replaying old refresh token triggers reuse detection & revokes session family
    const refReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: rtCookie },
    });
    assert.equal(refReplay.statusCode, 401);

    // Re-login to test MFA
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'alice@bugsnap.test', password: 'StrongPassword123!' },
    });
    assert.equal(login.statusCode, 200);
    const newAt = (login.json() as { data: { accessToken: string } }).data.accessToken;

    const mfaSetup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/setup',
      headers: { authorization: `Bearer ${newAt}` },
    });
    assert.equal(mfaSetup.statusCode, 200);
    const secret = (mfaSetup.json() as { data: { secret: string } }).data.secret;
    const validCode = computeTotpCode(secret);

    const mfaEnable = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enable',
      headers: { authorization: `Bearer ${newAt}` },
      payload: { code: validCode },
    });
    assert.equal(mfaEnable.statusCode, 200);

    // Login without TOTP must fail with MFA_REQUIRED
    const loginNoOtp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'alice@bugsnap.test', password: 'StrongPassword123!' },
    });
    assert.equal(loginNoOtp.statusCode, 401);
    assert.equal((loginNoOtp.json() as { error: { code: string } }).error.code, 'MFA_REQUIRED');

    // Login with TOTP succeeds
    const loginOtp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'alice@bugsnap.test', password: 'StrongPassword123!', totpCode: computeTotpCode(secret) },
    });
    assert.equal(loginOtp.statusCode, 200);
    assert.ok(accessToken.length > 10);
  } finally {
    await app.close();
  }
});

test('Multi-tenant isolation prevents cross-organization data access & IDOR', async () => {
  const { app } = await setupApp();
  try {
    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'a@org.test', password: 'PasswordA123!', name: 'Owner A', organizationName: 'Org A' },
    });
    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'b@org.test', password: 'PasswordB123!', name: 'Owner B', organizationName: 'Org B' },
    });

    const tokenA = (regA.json() as { data: { accessToken: string } }).data.accessToken;
    const orgA = (regA.json() as { data: { organizations: Array<{ id: string }> } }).data.organizations[0]!.id;
    const tokenB = (regB.json() as { data: { accessToken: string } }).data.accessToken;

    // Org A creates a project & bug report
    const prjA = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: 'Secret Project A', allowedOrigins: ['https://alpha.example.com'] },
    });
    assert.equal(prjA.statusCode, 201);
    const projectAId = (prjA.json() as { data: { id: string } }).data.id;

    const bugA = await app.inject({
      method: 'POST',
      url: '/api/v1/bugs',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        projectId: projectAId,
        title: 'Confidential Bug',
        description: 'Internal detail',
        severity: 'high',
      },
    });
    assert.equal(bugA.statusCode, 201);
    const bugAId = (bugA.json() as { data: { id: string } }).data.id;

    // Org B tries to access Org A's project via ID
    const crossPrj = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectAId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    assert.equal(crossPrj.statusCode, 404);

    // Org B tries to spoof X-Organization-Id header
    const spoofOrg = await app.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${tokenB}`, 'x-organization-id': orgA },
    });
    assert.equal(spoofOrg.statusCode, 403);

    // Org B tries to access Org A's bug report
    const crossBug = await app.inject({
      method: 'GET',
      url: `/api/v1/bugs/${bugAId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    assert.equal(crossBug.statusCode, 404);

    // Unauthenticated access denied
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/recordings' });
    assert.equal(unauth.statusCode, 401);
  } finally {
    await app.close();
  }
});

test('Ingestion pipeline validates consent, enforces authorized origins, deduplicates batches, and processes replay', async () => {
  const { app, db } = await setupApp();
  try {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'ing@org.test', password: 'PasswordIng123!', name: 'Ingest Owner', organizationName: 'Ingest Org' },
    });
    const token = (reg.json() as { data: { accessToken: string } }).data.accessToken;

    const prj = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Prod App', allowedOrigins: ['https://authorized.example.com'] },
    });
    const apiKey = (prj.json() as { data: { initialApiKey: string } }).data.initialApiKey;

    const basePayload = {
      sessionId: 'sess_test_0001',
      idempotencyKey: 'sess_test_0001:0:a',
      sequenceNumber: 0,
      consentGranted: true,
      consentPolicyVersion: '1.0',
      source: 'sdk',
      startedAt: Date.now() - 5000,
      endedAt: Date.now(),
      status: 'completed',
      pageUrl: 'https://authorized.example.com/checkout',
      pageTitle: 'Checkout',
      events: [
        { eventId: 'evt_1', type: 'meta', timestamp: Date.now() - 5000, message: 'Start' },
        { eventId: 'evt_2', type: 'runtime_error', timestamp: Date.now() - 1000, level: 'error', message: 'Boom with token Bearer abcdefghijkl1234' },
      ],
    };

    // Unauthorized origin rejected
    const badOrigin = await app.inject({
      method: 'POST',
      url: '/api/v1/ingest/batches',
      headers: { 'x-bugsnap-key': apiKey, origin: 'https://evil.example.com' },
      payload: { ...basePayload, pageUrl: 'https://evil.example.com/phish' },
    });
    assert.equal(badOrigin.statusCode, 403);

    // Missing consent rejected
    const noConsent = await app.inject({
      method: 'POST',
      url: '/api/v1/ingest/batches',
      headers: { 'x-bugsnap-key': apiKey },
      payload: { ...basePayload, consentGranted: false },
    });
    assert.equal(noConsent.statusCode, 400);

    // Valid upload accepted asynchronously (202)
    const ingest1 = await app.inject({
      method: 'POST',
      url: '/api/v1/ingest/batches',
      headers: { 'x-bugsnap-key': apiKey, origin: 'https://authorized.example.com' },
      payload: basePayload,
    });
    assert.equal(ingest1.statusCode, 202);
    const body1 = ingest1.json() as { data: { recordingId: string; duplicate: boolean } };
    assert.equal(body1.data.duplicate, false);

    // Duplicate retry acknowledged safely without re-enqueueing
    const ingestDup = await app.inject({
      method: 'POST',
      url: '/api/v1/ingest/batches',
      headers: { 'x-bugsnap-key': apiKey, origin: 'https://authorized.example.com' },
      payload: basePayload,
    });
    assert.equal(ingestDup.statusCode, 202);
    assert.equal((ingestDup.json() as { data: { duplicate: boolean } }).data.duplicate, true);

    // Process background ingestion queue
    const processed = await drainAllPendingJobs(db);
    assert.equal(processed, 1);

    // Replay events exist & bearer token was redacted server-side too
    const replayRes = await app.inject({
      method: 'GET',
      url: `/api/v1/recordings/${body1.data.recordingId}/events`,
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(replayRes.statusCode, 200);
    const eventsJson = JSON.stringify(replayRes.json());
    assert.equal(eventsJson.includes('abcdefghijkl1234'), false);
    assert.match(eventsJson, /REDACTED_TOKEN/);

    // Invalid API key rejected
    const badKey = await app.inject({
      method: 'POST',
      url: '/api/v1/ingest/batches',
      headers: { 'x-bugsnap-key': 'bsk_live_invalidinvalidinvalid' },
      payload: basePayload,
    });
    assert.equal(badKey.statusCode, 401);
  } finally {
    await app.close();
  }
});

test('Bug report attachments use short-lived HMAC-signed URLs with safe headers', async () => {
  const { app } = await setupApp();
  try {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'att@org.test', password: 'PasswordAtt123!', name: 'Att Owner', organizationName: 'Att Org' },
    });
    const token = (reg.json() as { data: { accessToken: string } }).data.accessToken;

    const prj = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Att Project' },
    });
    const projectId = (prj.json() as { data: { id: string } }).data.id;

    const bug = await app.inject({
      method: 'POST',
      url: '/api/v1/bugs',
      headers: { authorization: `Bearer ${token}` },
      payload: { projectId, title: 'Attach Test', description: 'Check signed URL', severity: 'low' },
    });
    const bugId = (bug.json() as { data: { id: string } }).data.id;

    const content = Buffer.from('diagnostic log line', 'utf8').toString('base64');
    const up = await app.inject({
      method: 'POST',
      url: `/api/v1/bugs/${bugId}/attachments`,
      headers: { authorization: `Bearer ${token}` },
      payload: { filename: 'trace.txt', mimeType: 'text/plain', contentBase64: content },
    });
    assert.equal(up.statusCode, 201);
    const downloadUrl = (up.json() as { data: { downloadUrl: string; id: string } }).data.downloadUrl;
    const attId = (up.json() as { data: { id: string } }).data.id;

    // Tampered token rejected
    const badDl = await app.inject({
      method: 'GET',
      url: `/api/v1/attachments/${attId}/download?token=tampered.token`,
    });
    assert.equal(badDl.statusCode, 403);

    // Valid signed URL downloads safely with attachment disposition & nosniff
    const okDl = await app.inject({ method: 'GET', url: downloadUrl });
    assert.equal(okDl.statusCode, 200);
    assert.equal(okDl.headers['x-content-type-options'], 'nosniff');
    assert.match(String(okDl.headers['content-disposition']), /attachment/);
    assert.equal(okDl.body, 'diagnostic log line');
  } finally {
    await app.close();
  }
});

test('Profile personalization, avatar upload, newsletter subscribe, and email preview work', async () => {
  const { app } = await setupApp();
  try {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'prof@org.test', password: 'PasswordProf123!', name: 'Maya', organizationName: 'Maya Org' },
    });
    const token = (reg.json() as { data: { accessToken: string } }).data.accessToken;
    const h = { authorization: `Bearer ${token}` };

    const providers = await app.inject({ method: 'GET', url: '/api/v1/auth/providers' });
    assert.equal(providers.statusCode, 200);

    const upd = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/profile',
      headers: h,
      payload: { name: 'Maya Chen', bio: 'Debugging specialist', themePreference: 'light-neo', soundEnabled: false },
    });
    assert.equal(upd.statusCode, 200);
    const updatedUser = (upd.json() as { data: { user: { name: string; bio: string; themePreference: string; soundEnabled: boolean } } }).data.user;
    assert.equal(updatedUser.name, 'Maya Chen');
    assert.equal(updatedUser.bio, 'Debugging specialist');
    assert.equal(updatedUser.themePreference, 'light-neo');
    assert.equal(updatedUser.soundEnabled, false);

    // Avatar upload & retrieval
    const pngBase64 = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
    const avUp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/avatar',
      headers: h,
      payload: { mimeType: 'image/png', contentBase64: pngBase64 },
    });
    assert.equal(avUp.statusCode, 201);
    const avatarUrl = (avUp.json() as { data: { avatarUrl: string } }).data.avatarUrl;
    const avGet = await app.inject({ method: 'GET', url: avatarUrl });
    assert.equal(avGet.statusCode, 200);
    assert.equal(avGet.headers['x-content-type-options'], 'nosniff');

    // Newsletter subscription & neomorphic email preview
    const sub = await app.inject({
      method: 'POST',
      url: '/api/v1/newsletter/subscribe',
      payload: { email: 'reader@bugsnap.test' },
    });
    assert.equal(sub.statusCode, 201);

    const preview = await app.inject({ method: 'GET', url: '/api/v1/notifications/email-preview' });
    assert.equal(preview.statusCode, 200);
    assert.match(preview.body, /BugSnap/);
    assert.match(preview.body, /#C8430D/);
  } finally {
    await app.close();
  }
});
