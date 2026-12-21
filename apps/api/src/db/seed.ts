import { getDb, nowIso, withTransaction } from './database.js';
import { writeAuditLog } from '../services/audit.js';
import { generateApiKey, hashPassword, newId, sha256Hex } from '../services/crypto.js';
import { objectStorage } from '../services/storage.js';

async function seed() {
  const db = getDb();
  const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get('demo@bugsnap.dev') as
    | { id: string }
    | undefined;

  if (existing) {
    console.log('Demo seed already exists (demo@bugsnap.dev). Skipping.');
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
              { tag: 'h2', text: 'Pro Team Plan — $49 / mo' },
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

  const buf1 = Buffer.from(JSON.stringify({ demo: true, events: rec1Events }), 'utf8');
  const buf2 = Buffer.from(JSON.stringify({ demo: true, events: rec2Events }), 'utf8');
  const buf3 = Buffer.from(JSON.stringify({ demo: true, events: rec3Events }), 'utf8');

  const obj1 = await objectStorage.putObject(`batches/${orgId}/${prjWebId}/${rec1Id}/${bat1Id}.json`, buf1);
  const obj2 = await objectStorage.putObject(`batches/${orgId}/${prjWebId}/${rec2Id}/${bat2Id}.json`, buf2);
  const obj3 = await objectStorage.putObject(`batches/${orgId}/${prjDocsId}/${rec3Id}/${bat3Id}.json`, buf3);

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, mfa_enabled, is_demo, created_at, updated_at)
       VALUES (?, 'demo@bugsnap.dev', 'Maya Chen', ?, 0, 1, ?, ?)`
    ).run(userId, demoPasswordHash, ts, ts);

    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, mfa_enabled, is_demo, created_at, updated_at)
       VALUES (?, 'alex@bugsnap.dev', 'Alex Rivera', ?, 0, 1, ?, ?)`
    ).run(devUserId, demoPasswordHash, ts, ts);

    db.prepare(
      `INSERT INTO organizations (id, name, slug, is_demo, created_at, updated_at)
       VALUES (?, 'Acme Demo Workspace', 'acme-demo', 1, ?, ?)`
    ).run(orgId, ts, ts);

    db.prepare(
      `INSERT INTO memberships (id, organization_id, user_id, role, created_at)
       VALUES (?, ?, ?, 'owner', ?)`
    ).run(newId('mem'), orgId, userId, ts);

    db.prepare(
      `INSERT INTO memberships (id, organization_id, user_id, role, created_at)
       VALUES (?, ?, ?, 'developer', ?)`
    ).run(newId('mem'), orgId, devUserId, ts);

    db.prepare(
      `INSERT INTO projects (id, organization_id, name, slug, description, retention_days, sampling_rate, status, is_demo, created_at, updated_at)
       VALUES (?, ?, 'Acme Web App (DEMO)', 'acme-web-demo', 'Clearly labeled sample web application sessions for exploring BugSnap replay.', 30, 1.0, 'active', 1, ?, ?)`
    ).run(prjWebId, orgId, ts, ts);

    db.prepare(
      `INSERT INTO projects (id, organization_id, name, slug, description, retention_days, sampling_rate, status, is_demo, created_at, updated_at)
       VALUES (?, ?, 'Developer Docs (DEMO)', 'dev-docs-demo', 'Sample documentation portal sessions demonstrating clean consent-aware telemetry.', 14, 0.5, 'active', 1, ?, ?)`
    ).run(prjDocsId, orgId, ts, ts);

    db.prepare(
      `INSERT INTO websites (id, organization_id, project_id, name, origin, environment, verified, created_at)
       VALUES (?, ?, ?, 'Acme Web Prod', 'https://app.acme-demo.dev', 'production', 1, ?)`
    ).run(newId('web'), orgId, prjWebId, ts);
    db.prepare(
      `INSERT INTO websites (id, organization_id, project_id, name, origin, environment, verified, created_at)
       VALUES (?, ?, ?, 'Localhost Sandbox', 'http://localhost:3000', 'development', 1, ?)`
    ).run(newId('web'), orgId, prjWebId, ts);
    db.prepare(
      `INSERT INTO websites (id, organization_id, project_id, name, origin, environment, verified, created_at)
       VALUES (?, ?, ?, 'Acme Docs', 'https://docs.acme-demo.dev', 'production', 1, ?)`
    ).run(newId('web'), orgId, prjDocsId, ts);

    db.prepare(
      `INSERT INTO api_keys (id, organization_id, project_id, name, key_prefix, key_hash, scopes, created_by, created_at)
       VALUES (?, ?, ?, 'Demo Sandbox Key', ?, ?, 'ingest', ?, ?)`
    ).run(newId('key'), orgId, prjWebId, webKey.prefix, webKey.hash, userId, ts);
    db.prepare(
      `INSERT INTO api_keys (id, organization_id, project_id, name, key_prefix, key_hash, scopes, created_by, created_at)
       VALUES (?, ?, ?, 'Docs Sample Key', ?, ?, 'ingest', ?, ?)`
    ).run(newId('key'), orgId, prjDocsId, docsKey.prefix, docsKey.hash, userId, ts);

    const exp = new Date(now + 30 * day).toISOString();
    const recInsert = db.prepare(
      `INSERT INTO recordings (id, organization_id, project_id, session_id, status, source, page_url, page_title, user_agent, viewport_width, viewport_height, consent_granted, consent_policy_version, started_at, ended_at, duration_ms, event_count, error_count, tags_json, is_demo, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'completed', 'demo', ?, ?, 'Mozilla/5.0 Chrome/131.0 BugSnap-Demo', 1280, 720, 1, '1.0', ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
    );

    recInsert.run(rec1Id, orgId, prjWebId, 'sess_demo_checkout_01', 'https://app.acme-demo.dev/billing/checkout', 'Billing Checkout — Acme', now - 2 * 3600_000, now - 2 * 3600_000 + 11400, 11400, rec1Events.length, 1, '["demo","checkout","critical"]', exp, new Date(now - 2 * 3600_000).toISOString(), ts);
    recInsert.run(rec2Id, orgId, prjWebId, 'sess_demo_webhooks_02', 'https://app.acme-demo.dev/settings/webhooks', 'Webhook Settings — Acme', now - day + 1000, now - day + 5400, 4400, rec2Events.length, 1, '["demo","webhooks"]', exp, new Date(now - day).toISOString(), ts);
    recInsert.run(rec3Id, orgId, prjDocsId, 'sess_demo_docs_03', 'https://docs.acme-demo.dev/sdk/privacy', 'Privacy Controls — Docs', now - 2 * day + 1000, now - 2 * day + 5200, 4200, rec3Events.length, 0, '["demo","docs","clean"]', exp, new Date(now - 2 * day).toISOString(), ts);

    const batInsert = db.prepare(
      `INSERT INTO recording_batches (id, organization_id, project_id, recording_id, idempotency_key, sequence_number, object_key, sha256_digest, byte_size, event_count, status, created_at, processed_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'processed', ?, ?)`
    );
    batInsert.run(bat1Id, orgId, prjWebId, rec1Id, 'demo:1:0', obj1.objectKey, obj1.sha256Digest, obj1.byteSize, rec1Events.length, ts, ts);
    batInsert.run(bat2Id, orgId, prjWebId, rec2Id, 'demo:2:0', obj2.objectKey, obj2.sha256Digest, obj2.byteSize, rec2Events.length, ts, ts);
    batInsert.run(bat3Id, orgId, prjDocsId, rec3Id, 'demo:3:0', obj3.objectKey, obj3.sha256Digest, obj3.byteSize, rec3Events.length, ts, ts);

    const evInsert = db.prepare(
      `INSERT INTO recording_events (id, organization_id, recording_id, batch_id, event_id, type, timestamp_ms, url, level, message, selector, x, y, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const [recId, batId, list] of [
      [rec1Id, bat1Id, rec1Events],
      [rec2Id, bat2Id, rec2Events],
      [rec3Id, bat3Id, rec3Events],
    ] as const) {
      for (const e of list) {
        const ev = e as Record<string, unknown>;
        evInsert.run(
          newId('rev'),
          orgId,
          recId,
          batId,
          String(ev.eventId),
          String(ev.type),
          Number(ev.timestamp),
          (ev.url as string | undefined) ?? null,
          (ev.level as string | undefined) ?? null,
          (ev.message as string | undefined) ?? null,
          (ev.selector as string | undefined) ?? null,
          (ev.x as number | undefined) ?? null,
          (ev.y as number | undefined) ?? null,
          ev.data ? JSON.stringify(ev.data) : null
        );
      }
    }

    db.prepare(
      `INSERT INTO error_events (id, organization_id, project_id, recording_id, fingerprint, level, message, stack, url, timestamp_ms, created_at)
       VALUES (?, ?, ?, ?, ?, 'error', ?, ?, 'https://app.acme-demo.dev/billing/checkout', ?, ?)`
    ).run(
      newId('err'),
      orgId,
      prjWebId,
      rec1Id,
      sha256Hex('currency-undefined').slice(0, 24),
      "TypeError: Cannot read properties of undefined (reading 'currency')",
      "TypeError: Cannot read properties of undefined (reading 'currency')\n    at formatInvoiceTotal (checkout.tsx:142:19)\n    at handleSubmit (checkout.tsx:88:24)",
      now - 2 * 3600_000 + 9120,
      new Date(now - 2 * 3600_000).toISOString()
    );

    db.prepare(
      `INSERT INTO error_events (id, organization_id, project_id, recording_id, fingerprint, level, message, stack, url, timestamp_ms, created_at)
       VALUES (?, ?, ?, ?, ?, 'error', ?, ?, 'https://app.acme-demo.dev/settings/webhooks', ?, ?)`
    ).run(
      newId('err'),
      orgId,
      prjWebId,
      rec2Id,
      sha256Hex('webhook-timeout').slice(0, 24),
      'WebhookPingTimeoutError: POST /api/webhooks/test exceeded 5000ms',
      'WebhookPingTimeoutError: request aborted\n    at pingEndpoint (webhooks.ts:51:11)',
      now - day + 5400,
      new Date(now - day).toISOString()
    );

    const bug1Id = newId('bug');
    const bug2Id = newId('bug');
    db.prepare(
      `INSERT INTO bug_reports (id, organization_id, project_id, recording_id, reporter_id, assignee_id, title, description, severity, status, reproduction_steps, expected_behavior, actual_behavior, error_timestamp_ms, tags_json, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'critical', 'investigating', ?, ?, ?, ?, '["demo","billing","regression"]', 1, ?, ?)`
    ).run(
      bug1Id,
      orgId,
      prjWebId,
      rec1Id,
      userId,
      devUserId,
      'Checkout crashes when applying promo code without currency field',
      'Applying LAUNCH20 before submitting subscription throws TypeError reading currency on undefined invoice summary.',
      '1. Navigate to /billing/checkout\n2. Enter promo code LAUNCH20\n3. Click Apply Promo Code\n4. Click Confirm Subscription',
      'Discounted invoice total renders with currency code USD and submits cleanly.',
      'UI crashes with TypeError: Cannot read properties of undefined (reading "currency") and routes to error page.',
      now - 2 * 3600_000 + 9120,
      ts,
      ts
    );

    db.prepare(
      `INSERT INTO bug_reports (id, organization_id, project_id, recording_id, reporter_id, assignee_id, title, description, severity, status, reproduction_steps, expected_behavior, actual_behavior, error_timestamp_ms, tags_json, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'medium', 'open', ?, ?, ?, ?, '["demo","webhooks"]', 1, ?, ?)`
    ).run(
      bug2Id,
      orgId,
      prjWebId,
      rec2Id,
      devUserId,
      'Webhook test button times out silently after 5 seconds',
      'Clicking Send Test Event raises an unhandled rejection when the target endpoint hangs past 5s.',
      '1. Open /settings/webhooks\n2. Enter a slow endpoint URL\n3. Click Send Test Event',
      'UI displays a clear timeout warning banner with retry option.',
      'Promise rejects unhandled and button stays frozen.',
      now - day + 5400,
      ts,
      ts
    );

    db.prepare(
      `INSERT INTO comments (id, organization_id, bug_report_id, author_id, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      newId('cmt'),
      orgId,
      bug1Id,
      devUserId,
      'Confirmed in the session replay at +9.1s. The coupon endpoint omits `invoice.currency` when a promo code adjusts the subtotal.',
      ts
    );

    writeAuditLog(db, {
      organizationId: orgId,
      actorId: userId,
      action: 'demo.workspace_seeded',
      resourceType: 'organization',
      resourceId: orgId,
      ipAddress: '127.0.0.1',
      metadata: { label: 'DEMO' },
    });
  });

  console.log('Seeded DEMO workspace successfully.');
  console.log('Demo credentials: demo@bugsnap.dev / BugSnapDemo123!');
  console.log('Local sandbox ingest API key (DEMO):', webKey.plaintext);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
