import { closeDb, connectDatabase, nowIso } from './database.js';
import { writeAuditLog } from '../services/audit.js';
import { generateApiKey, hashPassword, newId, sha256Hex } from '../services/crypto.js';
import { objectStorage } from '../services/storage.js';

async function seed() {
  const db = await connectDatabase();
  const existing = await db.collection('users').findOne({ email: 'demo@bugsnap.dev' });

  if (existing) {
    console.log('Demo seed already exists (demo@bugsnap.dev). Skipping.');
    await closeDb();
    return;
  }

  const demoPasswordHash = await hashPassword('BugSnapDemo123!');
  const ts = nowIso();
  const userId = newId('usr');
  const devUserId = newId('usr');
  const orgId = newId('org');
  const prjWebId = newId('prj');
  const prjDocsId = newId('prj');

  const webKey = generateApiKey('test');
  const docsKey = generateApiKey('test');

  const rec1Id = newId('rec');
  const rec2Id = newId('rec');
  const rec3Id = newId('rec');
  const now = Date.now();
  const day = 86400_000;

  const checkoutDom = {
    tag: 'div',
    attrs: { class: 'checkout-shell' },
    children: [
      {
        tag: 'header',
        attrs: { class: 'topbar' },
        children: [
          { tag: 'span', text: 'Acme Cloud — Billing & Checkout' },
          { tag: 'button', attrs: { id: 'btn-back' }, text: 'Back to Plans' },
        ],
      },
      {
        tag: 'main',
        attrs: { class: 'grid' },
        children: [
          {
            tag: 'section',
            attrs: { class: 'card' },
            children: [
              { tag: 'h2', text: 'Workspace Billing Check' },
              { tag: 'p', text: 'Includes 50,000 monthly session replays and SSO.' },
              { tag: 'input', attrs: { type: 'text', name: 'coupon', placeholder: 'Promo code' }, text: 'LAUNCH20' },
              { tag: 'input', attrs: { type: 'password', name: 'card_cvc', 'data-bugsnap-mask': 'true' }, masked: true, text: '[MASKED]' },
              { tag: 'button', attrs: { id: 'btn-apply-coupon', 'data-testid': 'apply-coupon' }, text: 'Apply Promo Code' },
              { tag: 'button', attrs: { id: 'btn-confirm-pay', 'data-testid': 'confirm-payment' }, text: 'Confirm Subscription' },
            ],
          },
        ],
      },
    ],
  };

  const settingsDom = {
    tag: 'div',
    attrs: { class: 'settings-shell' },
    children: [
      { tag: 'header', children: [{ tag: 'h2', text: 'Workspace API & Webhooks' }] },
      {
        tag: 'main',
        children: [
          { tag: 'input', attrs: { type: 'email', name: 'billing_email' }, masked: true, text: '[MASKED]' },
          { tag: 'input', attrs: { type: 'text', name: 'webhook_url' }, text: 'https://hooks.acme.example/bugsnap' },
          { tag: 'button', attrs: { id: 'btn-test-webhook' }, text: 'Send Test Event' },
        ],
      },
    ],
  };

  const rec1Events = [
    { eventId: 'evt_d1_0', type: 'meta', timestamp: now - 2 * 3600_000, url: 'https://app.acme-demo.dev/billing/checkout', message: 'Demo session initialized with explicit consent' },
    { eventId: 'evt_d1_1', type: 'full_snapshot', timestamp: now - 2 * 3600_000 + 180, url: 'https://app.acme-demo.dev/billing/checkout', data: { dom: checkoutDom } },
    { eventId: 'evt_d1_2', type: 'click', timestamp: now - 2 * 3600_000 + 2400, url: 'https://app.acme-demo.dev/billing/checkout', selector: 'input[name="coupon"]', x: 420, y: 270, data: { label: 'Promo code' } },
    { eventId: 'evt_d1_3', type: 'input_masked', timestamp: now - 2 * 3600_000 + 3800, url: 'https://app.acme-demo.dev/billing/checkout', selector: 'input[name="card_cvc"]', data: { masked: true, length: 3, reason: 'sensitive_field' } },
    { eventId: 'evt_d1_4', type: 'click', timestamp: now - 2 * 3600_000 + 5100, url: 'https://app.acme-demo.dev/billing/checkout', selector: 'button#btn-apply-coupon', x: 540, y: 315, data: { label: 'Apply Promo Code' } },
    { eventId: 'evt_d1_5', type: 'console_warn', timestamp: now - 2 * 3600_000 + 6200, level: 'warn', url: 'https://app.acme-demo.dev/billing/checkout', message: 'Coupon response missing discountCents; falling back to client calculation' },
    { eventId: 'evt_d1_6', type: 'click', timestamp: now - 2 * 3600_000 + 8900, url: 'https://app.acme-demo.dev/billing/checkout', selector: 'button#btn-confirm-pay', x: 540, y: 390, data: { label: 'Confirm Subscription' } },
    { eventId: 'evt_d1_7', type: 'runtime_error', timestamp: now - 2 * 3600_000 + 9120, level: 'error', url: 'https://app.acme-demo.dev/billing/checkout', message: "TypeError: Cannot read properties of undefined (reading 'currency')", stack: "TypeError: Cannot read properties of undefined (reading 'currency')\n    at formatInvoiceTotal (checkout.tsx:142:19)\n    at handleSubmit (checkout.tsx:88:24)" },
    { eventId: 'evt_d1_8', type: 'navigation', timestamp: now - 2 * 3600_000 + 11400, url: 'https://app.acme-demo.dev/billing/error?code=format_err', message: 'Navigated to error fallback screen' },
  ];

  const rec2Events = [
    { eventId: 'evt_d2_0', type: 'meta', timestamp: now - day + 1000, url: 'https://app.acme-demo.dev/settings/webhooks', message: 'Demo session initialized with explicit consent' },
    { eventId: 'evt_d2_1', type: 'full_snapshot', timestamp: now - day + 1200, url: 'https://app.acme-demo.dev/settings/webhooks', data: { dom: settingsDom } },
    { eventId: 'evt_d2_2', type: 'click', timestamp: now - day + 4200, url: 'https://app.acme-demo.dev/settings/webhooks', selector: 'button#btn-test-webhook', x: 360, y: 240, data: { label: 'Send Test Event' } },
    { eventId: 'evt_d2_3', type: 'unhandled_rejection', timestamp: now - day + 5400, level: 'error', url: 'https://app.acme-demo.dev/settings/webhooks', message: 'WebhookPingTimeoutError: POST /api/webhooks/test exceeded 5000ms', stack: 'WebhookPingTimeoutError: request aborted\n    at pingEndpoint (webhooks.ts:51:11)' },
  ];

  const rec3Events = [
    { eventId: 'evt_d3_0', type: 'meta', timestamp: now - 2 * day + 1000, url: 'https://docs.acme-demo.dev/sdk/privacy', message: 'Demo session initialized with explicit consent' },
    { eventId: 'evt_d3_1', type: 'full_snapshot', timestamp: now - 2 * day + 1150, url: 'https://docs.acme-demo.dev/sdk/privacy', data: { dom: settingsDom } },
    { eventId: 'evt_d3_2', type: 'scroll', timestamp: now - 2 * day + 3400, url: 'https://docs.acme-demo.dev/sdk/privacy', x: 0, y: 640 },
    { eventId: 'evt_d3_3', type: 'console_log', timestamp: now - 2 * day + 5200, level: 'info', url: 'https://docs.acme-demo.dev/sdk/privacy', message: 'BugSnap masking verifier passed: 0 sensitive fields exposed' },
  ];

  const bat1Id = newId('bat');
  const bat2Id = newId('bat');
  const bat3Id = newId('bat');

  const obj1 = await objectStorage.putObject(`batches/${orgId}/${prjWebId}/${rec1Id}/${bat1Id}.json`, Buffer.from(JSON.stringify({ demo: true, events: rec1Events }), 'utf8'));
  const obj2 = await objectStorage.putObject(`batches/${orgId}/${prjWebId}/${rec2Id}/${bat2Id}.json`, Buffer.from(JSON.stringify({ demo: true, events: rec2Events }), 'utf8'));
  const obj3 = await objectStorage.putObject(`batches/${orgId}/${prjDocsId}/${rec3Id}/${bat3Id}.json`, Buffer.from(JSON.stringify({ demo: true, events: rec3Events }), 'utf8'));

  await db.collection('users').insertMany([
    {
      id: userId,
      email: 'demo@bugsnap.dev',
      name: 'Maya Chen',
      password_hash: demoPasswordHash,
      bio: '',
      avatar_url: null,
      theme_preference: 'system',
      sound_enabled: 1,
      shortcuts_enabled: 1,
      email_notifications: 1,
      mfa_enabled: 0,
      mfa_secret_enc: null,
      email_verified: 1,
      is_demo: 1,
      created_at: ts,
      updated_at: ts,
    },
    {
      id: devUserId,
      email: 'alex@bugsnap.dev',
      name: 'Alex Rivera',
      password_hash: demoPasswordHash,
      bio: '',
      avatar_url: null,
      theme_preference: 'system',
      sound_enabled: 1,
      shortcuts_enabled: 1,
      email_notifications: 1,
      mfa_enabled: 0,
      mfa_secret_enc: null,
      email_verified: 1,
      is_demo: 1,
      created_at: ts,
      updated_at: ts,
    },
  ]);

  await db.collection('organizations').insertOne({
    id: orgId,
    name: 'Acme Demo Workspace',
    slug: 'acme-demo',
    logo_url: '',
    is_demo: 1,
    created_at: ts,
    updated_at: ts,
  });

  await db.collection('memberships').insertMany([
    { id: newId('mem'), organization_id: orgId, user_id: userId, role: 'owner', created_at: ts },
    { id: newId('mem'), organization_id: orgId, user_id: devUserId, role: 'developer', created_at: ts },
  ]);

  await db.collection('projects').insertMany([
    {
      id: prjWebId,
      organization_id: orgId,
      name: 'Acme Web App (DEMO)',
      slug: 'acme-web-demo',
      description: 'Clearly labeled sample web application sessions for exploring BugSnap replay.',
      retention_days: 30,
      sampling_rate: 1.0,
      status: 'active',
      is_demo: 1,
      created_at: ts,
      updated_at: ts,
    },
    {
      id: prjDocsId,
      organization_id: orgId,
      name: 'Developer Docs (DEMO)',
      slug: 'dev-docs-demo',
      description: 'Sample documentation portal sessions demonstrating clean consent-aware telemetry.',
      retention_days: 14,
      sampling_rate: 0.5,
      status: 'active',
      is_demo: 1,
      created_at: ts,
      updated_at: ts,
    },
  ]);

  await db.collection('websites').insertMany([
    { id: newId('web'), organization_id: orgId, project_id: prjWebId, name: 'Acme Web Prod', origin: 'https://app.acme-demo.dev', environment: 'production', verified: 1, created_at: ts },
    { id: newId('web'), organization_id: orgId, project_id: prjWebId, name: 'Localhost Sandbox', origin: 'http://localhost:3000', environment: 'development', verified: 1, created_at: ts },
    { id: newId('web'), organization_id: orgId, project_id: prjDocsId, name: 'Acme Docs', origin: 'https://docs.acme-demo.dev', environment: 'production', verified: 1, created_at: ts },
  ]);

  await db.collection('api_keys').insertMany([
    { id: newId('key'), organization_id: orgId, project_id: prjWebId, name: 'Demo Sandbox Key', key_prefix: webKey.prefix, key_hash: webKey.hash, scopes: 'ingest', last_used_at: null, expires_at: null, revoked_at: null, created_by: userId, created_at: ts },
    { id: newId('key'), organization_id: orgId, project_id: prjDocsId, name: 'Docs Sample Key', key_prefix: docsKey.prefix, key_hash: docsKey.hash, scopes: 'ingest', last_used_at: null, expires_at: null, revoked_at: null, created_by: userId, created_at: ts },
  ]);

  const exp = new Date(now + 30 * day).toISOString();
  await db.collection('recordings').insertMany([
    { id: rec1Id, organization_id: orgId, project_id: prjWebId, session_id: 'sess_demo_checkout_01', status: 'completed', source: 'demo', page_url: 'https://app.acme-demo.dev/billing/checkout', page_title: 'Billing Checkout — Acme', user_agent: 'Mozilla/5.0 Chrome/131.0 BugSnap-Demo', viewport_width: 1280, viewport_height: 720, consent_granted: 1, consent_policy_version: '1.0', started_at: now - 2 * 3600_000, ended_at: now - 2 * 3600_000 + 11400, duration_ms: 11400, event_count: rec1Events.length, error_count: 1, tags_json: '["demo","checkout","critical"]', is_demo: 1, expires_at: exp, created_at: new Date(now - 2 * 3600_000).toISOString(), updated_at: ts },
    { id: rec2Id, organization_id: orgId, project_id: prjWebId, session_id: 'sess_demo_webhooks_02', status: 'completed', source: 'demo', page_url: 'https://app.acme-demo.dev/settings/webhooks', page_title: 'Webhook Settings — Acme', user_agent: 'Mozilla/5.0 Chrome/131.0 BugSnap-Demo', viewport_width: 1280, viewport_height: 720, consent_granted: 1, consent_policy_version: '1.0', started_at: now - day + 1000, ended_at: now - day + 5400, duration_ms: 4400, event_count: rec2Events.length, error_count: 1, tags_json: '["demo","webhooks"]', is_demo: 1, expires_at: exp, created_at: new Date(now - day).toISOString(), updated_at: ts },
    { id: rec3Id, organization_id: orgId, project_id: prjDocsId, session_id: 'sess_demo_docs_03', status: 'completed', source: 'demo', page_url: 'https://docs.acme-demo.dev/sdk/privacy', page_title: 'Privacy Controls — Docs', user_agent: 'Mozilla/5.0 Chrome/131.0 BugSnap-Demo', viewport_width: 1280, viewport_height: 720, consent_granted: 1, consent_policy_version: '1.0', started_at: now - 2 * day + 1000, ended_at: now - 2 * day + 5200, duration_ms: 4200, event_count: rec3Events.length, error_count: 0, tags_json: '["demo","docs","clean"]', is_demo: 1, expires_at: exp, created_at: new Date(now - 2 * day).toISOString(), updated_at: ts },
  ]);

  await db.collection('recording_batches').insertMany([
    { id: bat1Id, organization_id: orgId, project_id: prjWebId, recording_id: rec1Id, idempotency_key: 'demo:1:0', sequence_number: 0, object_key: obj1.objectKey, sha256_digest: obj1.sha256Digest, byte_size: obj1.byteSize, event_count: rec1Events.length, status: 'processed', created_at: ts, processed_at: ts },
    { id: bat2Id, organization_id: orgId, project_id: prjWebId, recording_id: rec2Id, idempotency_key: 'demo:2:0', sequence_number: 0, object_key: obj2.objectKey, sha256_digest: obj2.sha256Digest, byte_size: obj2.byteSize, event_count: rec2Events.length, status: 'processed', created_at: ts, processed_at: ts },
    { id: bat3Id, organization_id: orgId, project_id: prjDocsId, recording_id: rec3Id, idempotency_key: 'demo:3:0', sequence_number: 0, object_key: obj3.objectKey, sha256_digest: obj3.sha256Digest, byte_size: obj3.byteSize, event_count: rec3Events.length, status: 'processed', created_at: ts, processed_at: ts },
  ]);

  const eventDocs: Array<Record<string, unknown>> = [];
  for (const [recId, batId, list] of [
    [rec1Id, bat1Id, rec1Events],
    [rec2Id, bat2Id, rec2Events],
    [rec3Id, bat3Id, rec3Events],
  ] as const) {
    for (const e of list) {
      const ev = e as Record<string, unknown>;
      eventDocs.push({
        id: newId('rev'),
        organization_id: orgId,
        recording_id: recId,
        batch_id: batId,
        event_id: String(ev.eventId),
        type: String(ev.type),
        timestamp_ms: Number(ev.timestamp),
        url: (ev.url as string | undefined) ?? null,
        level: (ev.level as string | undefined) ?? null,
        message: (ev.message as string | undefined) ?? null,
        selector: (ev.selector as string | undefined) ?? null,
        x: (ev.x as number | undefined) ?? null,
        y: (ev.y as number | undefined) ?? null,
        payload_json: ev.data ? JSON.stringify(ev.data) : null,
      });
    }
  }
  await db.collection('recording_events').insertMany(eventDocs);

  await db.collection('error_events').insertMany([
    {
      id: newId('err'),
      organization_id: orgId,
      project_id: prjWebId,
      recording_id: rec1Id,
      fingerprint: sha256Hex('currency-undefined').slice(0, 24),
      level: 'error',
      message: "TypeError: Cannot read properties of undefined (reading 'currency')",
      stack: "TypeError: Cannot read properties of undefined (reading 'currency')\n    at formatInvoiceTotal (checkout.tsx:142:19)\n    at handleSubmit (checkout.tsx:88:24)",
      url: 'https://app.acme-demo.dev/billing/checkout',
      timestamp_ms: now - 2 * 3600_000 + 9120,
      created_at: new Date(now - 2 * 3600_000).toISOString(),
    },
    {
      id: newId('err'),
      organization_id: orgId,
      project_id: prjWebId,
      recording_id: rec2Id,
      fingerprint: sha256Hex('webhook-timeout').slice(0, 24),
      level: 'error',
      message: 'WebhookPingTimeoutError: POST /api/webhooks/test exceeded 5000ms',
      stack: 'WebhookPingTimeoutError: request aborted\n    at pingEndpoint (webhooks.ts:51:11)',
      url: 'https://app.acme-demo.dev/settings/webhooks',
      timestamp_ms: now - day + 5400,
      created_at: new Date(now - day).toISOString(),
    },
  ]);

  const bug1Id = newId('bug');
  const bug2Id = newId('bug');
  await db.collection('bug_reports').insertMany([
    {
      id: bug1Id,
      organization_id: orgId,
      project_id: prjWebId,
      recording_id: rec1Id,
      reporter_id: userId,
      assignee_id: devUserId,
      title: 'Checkout crashes when applying promo code without currency field',
      description: 'Applying LAUNCH20 before submitting subscription throws TypeError reading currency on undefined invoice summary.',
      severity: 'critical',
      status: 'investigating',
      reproduction_steps: '1. Navigate to /billing/checkout\n2. Enter promo code LAUNCH20\n3. Click Apply Promo Code\n4. Click Confirm Subscription',
      expected_behavior: 'Discounted invoice total renders with currency code USD and submits cleanly.',
      actual_behavior: 'UI crashes with TypeError: Cannot read properties of undefined (reading "currency") and routes to error page.',
      error_timestamp_ms: now - 2 * 3600_000 + 9120,
      tags_json: '["demo","billing","regression"]',
      is_demo: 1,
      created_at: ts,
      updated_at: ts,
    },
    {
      id: bug2Id,
      organization_id: orgId,
      project_id: prjWebId,
      recording_id: rec2Id,
      reporter_id: devUserId,
      assignee_id: null,
      title: 'Webhook test button times out silently after 5 seconds',
      description: 'Clicking Send Test Event raises an unhandled rejection when the target endpoint hangs past 5s.',
      severity: 'medium',
      status: 'open',
      reproduction_steps: '1. Open /settings/webhooks\n2. Enter a slow endpoint URL\n3. Click Send Test Event',
      expected_behavior: 'UI displays a clear timeout warning banner with retry option.',
      actual_behavior: 'Promise rejects unhandled and button stays frozen.',
      error_timestamp_ms: now - day + 5400,
      tags_json: '["demo","webhooks"]',
      is_demo: 1,
      created_at: ts,
      updated_at: ts,
    },
  ]);

  await db.collection('comments').insertOne({
    id: newId('cmt'),
    organization_id: orgId,
    bug_report_id: bug1Id,
    author_id: devUserId,
    body: 'Confirmed in the session replay at +9.1s. The coupon endpoint omits `invoice.currency` when a promo code adjusts the subtotal.',
    created_at: ts,
  });

  await writeAuditLog(db, {
    organizationId: orgId,
    actorId: userId,
    action: 'demo.workspace_seeded',
    resourceType: 'organization',
    resourceId: orgId,
    ipAddress: '127.0.0.1',
    metadata: { label: 'DEMO' },
  });

  console.log('Seeded DEMO workspace in MongoDB successfully.');
  console.log('Demo credentials: demo@bugsnap.dev / BugSnapDemo123!');
  console.log('Local sandbox ingest API key (DEMO):', webKey.plaintext);
  await closeDb();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
