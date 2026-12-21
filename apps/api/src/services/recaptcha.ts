import { config } from '../config.js';
import { logger } from '../logger.js';

export interface RecaptchaResult {
  success: boolean;
  skipped: boolean;
  reason?: string;
}

export async function verifyRecaptchaV2(
  token: string | undefined,
  remoteIp?: string
): Promise<RecaptchaResult> {
  // If no secret key is configured, skip gracefully in dev/test; never silently bypass if key IS set.
  if (!config.recaptchaSecretKey) {
    return { success: true, skipped: true };
  }

  if (!token || token.trim().length < 10) {
    return { success: false, skipped: false, reason: 'Please complete the reCAPTCHA verification.' };
  }

  try {
    const body = new URLSearchParams({
      secret: config.recaptchaSecretKey,
      response: token.trim(),
      ...(remoteIp ? { remoteip: remoteIp } : {}),
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      logger.warn('reCAPTCHA siteverify HTTP error', { status: res.status });
      return { success: false, skipped: false, reason: 'Verification service temporarily unavailable.' };
    }

    const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (!data.success) {
      return { success: false, skipped: false, reason: 'reCAPTCHA check failed. Please try again.' };
    }
    return { success: true, skipped: false };
  } catch (err) {
    logger.error('reCAPTCHA verify exception', {
      error: err instanceof Error ? err.message : String(err),
    });
    return { success: false, skipped: false, reason: 'Unable to verify reCAPTCHA right now.' };
  }
}
