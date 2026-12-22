import { config } from '../config.js';
import { logger } from '../logger.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export interface EmailSendResult {
  sent: boolean;
  configured: boolean;
  id?: string;
  reason?: string;
}

/**
 * Spatial Paper, Graphite & Ember Orange HTML Email Shell — table-based with inline styles
 * compatible with Gmail, Apple Mail, Outlook, and mobile clients.
 */
export function renderNeomorphicEmail(opts: {
  preheader: string;
  badge: string;
  title: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
}): string {
  const safePreheader = escapeHtml(opts.preheader);
  const safeBadge = escapeHtml(opts.badge);
  const safeTitle = escapeHtml(opts.title);
  const ctaBlock =
    opts.ctaLabel && opts.ctaUrl
      ? `<tr>
          <td style="padding: 8px 0 24px 0;">
            <a href="${escapeHtml(opts.ctaUrl)}" style="display:inline-block;padding:11px 22px;border-radius:10px;background:#C8430D;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:500;">
              ${escapeHtml(opts.ctaLabel)}
            </a>
          </td>
        </tr>`
      : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0" />
    <title>${safeTitle}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#ECEEF1;color:#14161A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${safePreheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#ECEEF1;padding:36px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#FFFFFF;border-radius:16px;border:1px solid rgba(20,22,26,0.09);box-shadow:0 12px 32px -12px rgba(17,19,24,0.12);padding:32px;">
            <tr>
              <td style="padding-bottom:20px;border-bottom:1px solid rgba(20,22,26,0.08);">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td style="width:36px;height:36px;border-radius:8px;vertical-align:middle;">
                      <img src="${escapeHtml(config.siteUrl)}/bugsnap-logo.png" alt="BugSnap" width="32" height="32" style="display:block;border-radius:6px;object-fit:contain;" />
                    </td>
                    <td style="padding-left:10px;">
                      <div style="font-size:14px;font-weight:600;letter-spacing:0.01em;color:#14161A;">BugSnap</div>
                      <div style="font-size:11px;color:#68707C;">Every bug has a story</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding-top:24px;">
                <span style="display:inline-block;padding:3px 9px;border-radius:6px;background-color:#FEF1EB;border:1px solid rgba(200,67,13,0.22);color:#C8430D;font-size:11px;font-weight:500;">${safeBadge}</span>
                <h1 style="margin:14px 0 12px 0;font-size:22px;line-height:1.25;font-weight:500;letter-spacing:-0.015em;color:#14161A;">${safeTitle}</h1>
                <div style="font-size:14px;line-height:1.6;color:#4B505A;background-color:#F6F7F9;border-radius:10px;border:1px solid rgba(20,22,26,0.06);padding:16px;margin-bottom:20px;">
                  ${opts.bodyHtml}
                </div>
              </td>
            </tr>
            ${ctaBlock}
            <tr>
              <td style="padding-top:18px;border-top:1px solid rgba(20,22,26,0.08);font-size:12px;line-height:1.6;color:#68707C;">
                ${opts.footerNote ?? 'Transactional notification from BugSnap.'}<br />
                <a href="${escapeHtml(config.siteUrl)}/legal/privacy" style="color:#C8430D;text-decoration:none;">Privacy</a> &nbsp;·&nbsp;
                <a href="${escapeHtml(config.siteUrl)}/legal/terms" style="color:#C8430D;text-decoration:none;">Terms</a> &nbsp;·&nbsp;
                <a href="${escapeHtml(config.siteUrl)}/settings" style="color:#C8430D;text-decoration:none;">Preferences</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<EmailSendResult> {
  if (!config.resendApiKey) {
    logger.info('Resend email skipped (RESEND_API_KEY not configured)', {
      to: params.to,
      subject: params.subject,
    });
    return { sent: false, configured: false, reason: 'RESEND_API_KEY is not configured' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.resendFromEmail,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      logger.warn('Resend API rejected email', { status: res.status, body: errText.slice(0, 200) });
      return { sent: false, configured: true, reason: `Resend HTTP ${res.status}` };
    }

    const data = (await res.json()) as { id?: string };
    return { sent: true, configured: true, id: data.id };
  } catch (err) {
    logger.error('Resend send failure', { error: err instanceof Error ? err.message : String(err) });
    return { sent: false, configured: true, reason: 'Network error sending email' };
  }
}

export async function sendWelcomeEmail(to: string, name: string): Promise<EmailSendResult> {
  const safeName = escapeHtml(name);
  const html = renderNeomorphicEmail({
    preheader: `Welcome to BugSnap, ${name}`,
    badge: 'Welcome',
    title: `Welcome aboard, ${name}.`,
    bodyHtml: `<p style="margin:0 0 12px 0;">Your isolated BugSnap workspace is ready. Register your first authorized origin, issue a scoped API key, and start capturing consent-aware session replays with automatic source masking.</p>
               <p style="margin:0;color:#4ADE80;font-family:ui-monospace,monospace;font-size:12px;">✓ Passwords, emails &amp; payment cards masked at SDK level</p>`,
    ctaLabel: 'Open Dashboard',
    ctaUrl: `${config.siteUrl}/dashboard`,
  });
  return sendResendEmail({
    to,
    subject: 'Welcome to BugSnap — Every bug has a story',
    html,
    text: `Welcome to BugSnap, ${name}! Open your dashboard: ${config.siteUrl}/dashboard`,
  });
}

export async function sendNewsletterWelcomeEmail(
  to: string,
  unsubscribeToken: string
): Promise<EmailSendResult> {
  const unsubUrl = `${config.siteUrl}/api/v1/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`;
  const html = renderNeomorphicEmail({
    preheader: 'You are subscribed to BugSnap Engineering Updates',
    badge: 'Newsletter',
    title: 'Thanks for subscribing.',
    bodyHtml: `<p style="margin:0 0 12px 0;">You will receive release notes on our recording SDK, Manifest V3 extension, security advisories, and practical debugging deep dives. Zero spam, ever.</p>`,
    ctaLabel: 'Explore Documentation',
    ctaUrl: `${config.siteUrl}/docs`,
    footerNote: `Prefer fewer emails? <a href="${escapeHtml(unsubUrl)}" style="color:#FB7185;text-decoration:none;">Unsubscribe instantly</a>.`,
  });
  return sendResendEmail({
    to,
    subject: 'BugSnap Newsletter Subscription Confirmed',
    html,
    text: `Thanks for subscribing to BugSnap updates. Unsubscribe anytime: ${unsubUrl}`,
  });
}

export async function sendBugNotificationEmail(params: {
  to: string;
  bugTitle: string;
  severity: string;
  bugId: string;
  projectName: string;
}): Promise<EmailSendResult> {
  const html = renderNeomorphicEmail({
    preheader: `[${params.severity.toUpperCase()}] ${params.bugTitle}`,
    badge: `Bug · ${params.severity}`,
    title: params.bugTitle,
    bodyHtml: `<p style="margin:0 0 8px 0;color:#F5F3FA;">A new bug report was filed in <strong>${escapeHtml(params.projectName)}</strong>.</p>
               <p style="margin:0;font-family:ui-monospace,monospace;font-size:12px;color:#FB7185;">Severity: ${escapeHtml(params.severity.toUpperCase())}</p>`,
    ctaLabel: 'Inspect Bug Report',
    ctaUrl: `${config.siteUrl}/bugs/${encodeURIComponent(params.bugId)}`,
  });
  return sendResendEmail({
    to: params.to,
    subject: `[BugSnap ${params.severity.toUpperCase()}] ${params.bugTitle}`,
    html,
    text: `New ${params.severity} bug in ${params.projectName}: ${params.bugTitle} — ${config.siteUrl}/bugs/${params.bugId}`,
  });
}

export async function sendTeamInvitationEmail(params: {
  to: string;
  orgName: string;
  inviterName: string;
  role: string;
  inviteUrl: string;
}): Promise<EmailSendResult> {
  const safeOrg = escapeHtml(params.orgName);
  const safeInviter = escapeHtml(params.inviterName);
  const safeRole = escapeHtml(params.role.toUpperCase());
  const html = renderNeomorphicEmail({
    preheader: `${params.inviterName} invited you to join ${params.orgName} on BugSnap`,
    badge: `Workspace Invite · ${safeRole}`,
    title: `Join ${params.orgName} on BugSnap`,
    bodyHtml: `<p style="margin:0 0 12px 0;"><strong>${safeInviter}</strong> invited you to collaborate in the <strong>${safeOrg}</strong> workspace as a <strong>${safeRole}</strong>.</p>
               <p style="margin:0;font-size:12px;color:#68707C;">This invitation link expires in 7 days. Sign in or create an account with <strong>${escapeHtml(params.to)}</strong> to accept.</p>`,
    ctaLabel: 'Accept Invitation & Join',
    ctaUrl: params.inviteUrl,
  });
  return sendResendEmail({
    to: params.to,
    subject: `${params.inviterName} invited you to ${params.orgName} on BugSnap`,
    html,
    text: `${params.inviterName} invited you to join ${params.orgName} (${params.role}) on BugSnap. Accept here: ${params.inviteUrl}`,
  });
}

export async function sendVerificationCodeEmail(params: {
  to: string;
  name: string;
  code: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(params.name);
  const safeCode = escapeHtml(params.code);
  const html = renderNeomorphicEmail({
    preheader: `Your BugSnap verification code is ${params.code}`,
    badge: 'Email Verification',
    title: 'Verify your email address',
    bodyHtml: `<p style="margin:0 0 12px 0;">Hi ${safeName}, enter this 6-digit verification code to confirm your BugSnap account:</p>
               <div style="margin:12px 0;padding:14px 18px;border-radius:10px;background:#171A20;color:#F97316;font-family:ui-monospace,monospace;font-size:26px;font-weight:700;letter-spacing:0.28em;text-align:center;">${safeCode}</div>
               <p style="margin:0;font-size:12px;color:#68707C;">This code expires in 15 minutes. If you did not create an account, you can safely ignore this email.</p>`,
    ctaLabel: 'Open Verification Page',
    ctaUrl: `${config.siteUrl}/verify-email`,
  });
  return sendResendEmail({
    to: params.to,
    subject: `${params.code} is your BugSnap verification code`,
    html,
    text: `Hi ${params.name}, your BugSnap verification code is ${params.code}. It expires in 15 minutes.`,
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  resetUrl: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(params.name);
  const html = renderNeomorphicEmail({
    preheader: 'Reset your BugSnap workspace password',
    badge: 'Account Recovery',
    title: 'Reset your password',
    bodyHtml: `<p style="margin:0 0 12px 0;">Hi ${safeName}, we received a request to reset the password for your BugSnap account.</p>
               <p style="margin:0;font-size:12px;color:#68707C;">This recovery link expires in 30 minutes and revokes existing active sessions once used. If you did not request this, ignore this email.</p>`,
    ctaLabel: 'Reset Password',
    ctaUrl: params.resetUrl,
  });
  return sendResendEmail({
    to: params.to,
    subject: 'Reset your BugSnap password',
    html,
    text: `Reset your BugSnap password here (valid 30 minutes): ${params.resetUrl}`,
  });
}
