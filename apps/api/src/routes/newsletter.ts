import { FastifyInstance } from 'fastify';
import { Errors, newsletterSubscribeSchema } from '@bugsnap/shared';
import { config } from '../config.js';
import { getDb, nowIso } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { ok } from '../middleware/errorHandler.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { generateOpaqueToken, newId } from '../services/crypto.js';
import {
  renderNeomorphicEmail,
  sendNewsletterWelcomeEmail,
  sendResendEmail,
} from '../services/email.js';
import { verifyRecaptchaV2 } from '../services/recaptcha.js';

export async function newsletterRoutes(app: FastifyInstance): Promise<void> {
  const nlLimiter = createRateLimiter('newsletter', 20);

  app.post('/api/v1/newsletter/subscribe', { preHandler: nlLimiter }, async (request, reply) => {
    const input = newsletterSubscribeSchema.parse(request.body);
    const captcha = await verifyRecaptchaV2(input.recaptchaToken, request.ip);
    if (!captcha.success) {
      throw Errors.validation(captcha.reason || 'reCAPTCHA verification failed');
    }

    const db = getDb();
    const ts = nowIso();
    const existing = db
      .prepare(`SELECT id, status, unsubscribe_token FROM newsletter_subscribers WHERE email = ?`)
      .get(input.email) as
      | { id: string; status: string; unsubscribe_token: string }
      | undefined;

    let unsubToken = existing?.unsubscribe_token ?? generateOpaqueToken(24);
    if (existing) {
      db.prepare(
        `UPDATE newsletter_subscribers SET status = 'subscribed', consent_at = ?, unsubscribed_at = NULL WHERE id = ?`
      ).run(ts, existing.id);
    } else {
      db.prepare(
        `INSERT INTO newsletter_subscribers (id, email, status, unsubscribe_token, consent_at, created_at)
         VALUES (?, ?, 'subscribed', ?, ?, ?)`
      ).run(newId('sub'), input.email, unsubToken, ts, ts);
    }

    const mail = await sendNewsletterWelcomeEmail(input.email, unsubToken);
    return ok(
      reply,
      {
        subscribed: true,
        emailSent: mail.sent,
        emailConfigured: mail.configured,
        message: mail.sent
          ? 'Subscribed! Check your inbox for your confirmation email.'
          : 'Subscribed! Confirm RESEND_API_KEY in .env to enable live email delivery.',
      },
      201
    );
  });

  app.get('/api/v1/newsletter/unsubscribe', async (request, reply) => {
    const { token } = request.query as { token?: string };
    if (!token || token.length < 16) {
      return reply.status(400).type('text/html').send(
        renderNeomorphicEmail({
          preheader: 'Invalid link',
          badge: 'Newsletter',
          title: 'Invalid unsubscribe link',
          bodyHtml: '<p style="margin:0;">This unsubscribe token is missing or invalid.</p>',
          ctaLabel: 'Return to BugSnap',
          ctaUrl: config.siteUrl,
        })
      );
    }

    const db = getDb();
    db.prepare(
      `UPDATE newsletter_subscribers SET status = 'unsubscribed', unsubscribed_at = ? WHERE unsubscribe_token = ?`
    ).run(nowIso(), token);

    return reply.status(200).type('text/html').send(
      renderNeomorphicEmail({
        preheader: 'Unsubscribed',
        badge: 'Confirmed',
        title: 'You have been unsubscribed.',
        bodyHtml: '<p style="margin:0;">You will no longer receive BugSnap newsletter emails.</p>',
        ctaLabel: 'Return to BugSnap',
        ctaUrl: config.siteUrl,
      })
    );
  });

  app.post('/api/v1/notifications/test', { preHandler: requireAuth }, async (request, reply) => {
    const html = renderNeomorphicEmail({
      preheader: 'BugSnap Neomorphic Email Test',
      badge: 'Test Notification',
      title: `Everything looks sharp, ${request.authUser!.name}.`,
      bodyHtml:
        '<p style="margin:0 0 10px 0;">This is a live test notification styled in BugSnap Dark Neomorphism, delivered via the Resend API.</p>' +
        '<p style="margin:0;font-family:ui-monospace,monospace;font-size:12px;color:#4ADE80;">✓ Sender verified · TLS encrypted</p>',
      ctaLabel: 'Open Settings',
      ctaUrl: `${config.siteUrl}/settings`,
    });

    const result = await sendResendEmail({
      to: request.authUser!.email,
      subject: 'BugSnap Test Notification — Dark Neomorphic Template',
      html,
      text: `BugSnap test notification for ${request.authUser!.email}`,
    });

    return ok(reply, result);
  });

  app.get('/api/v1/notifications/email-preview', async (_request, reply) => {
    const html = renderNeomorphicEmail({
      preheader: 'Preview of BugSnap Dark Neomorphic Email',
      badge: 'Email Preview',
      title: 'Every bug has a story.',
      bodyHtml:
        '<p style="margin:0 0 10px 0;color:#14161A;">A <strong>critical</strong> error was captured in <strong>Acme Web App</strong>.</p>' +
        '<p style="margin:0;font-family:ui-monospace,monospace;font-size:12px;color:#C8430D;">TypeError: Cannot read properties of undefined (reading \'currency\')</p>',
      ctaLabel: 'Replay Session',
      ctaUrl: `${config.siteUrl}/recordings`,
    });
    return reply.status(200).type('text/html').send(html);
  });
}
