import crypto from 'node:crypto';
import { FastifyInstance, FastifyReply } from 'fastify';
import {
  ERROR_CODES,
  AppError,
  Errors,
  getPermissionsForRole,
  loginSchema,
  mfaVerifySchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerSchema,
  updateProfileSchema,
  uploadAvatarSchema,
  verifyEmailSchema,
} from '@bugsnap/shared';
import { config } from '../config.js';
import { getDb, nowIso, withTransaction } from '../db/database.js';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  requireAuth,
} from '../middleware/auth.js';
import { ok } from '../middleware/errorHandler.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { writeAuditLog } from '../services/audit.js';
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  generateTotpSecret,
  hashOpaqueToken,
  hashPassword,
  newId,
  signAccessToken,
  verifyPassword,
  verifyTotpCode,
} from '../services/crypto.js';
import {
  sendPasswordResetEmail,
  sendVerificationCodeEmail,
  sendWelcomeEmail,
} from '../services/email.js';
import { verifyRecaptchaV2 } from '../services/recaptcha.js';
import { objectStorage } from '../services/storage.js';

const OAUTH_STATE_COOKIE = 'bugsnap_oauth_state';
const OAUTH_NEXT_COOKIE = 'bugsnap_oauth_next';

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'workspace';
}

function sanitizeNextPath(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return '/dashboard';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/dashboard';
  }
  return trimmed.slice(0, 256);
}

function setAuthCookies(reply: FastifyReply, accessToken: string, refreshToken: string): void {
  const sameSite = config.cookieSecure ? ('none' as const) : ('lax' as const);
  const common = {
    httpOnly: true,
    sameSite,
    secure: config.cookieSecure,
    path: '/',
  };
  reply.setCookie(ACCESS_COOKIE, accessToken, { ...common, maxAge: config.accessTokenTtlSeconds });
  reply.setCookie(REFRESH_COOKIE, refreshToken, { ...common, maxAge: config.refreshTokenTtlSeconds });
}

function clearAuthCookies(reply: FastifyReply): void {
  const sameSite = config.cookieSecure ? ('none' as const) : ('lax' as const);
  const opts = { path: '/', sameSite, secure: config.cookieSecure };
  reply.clearCookie(ACCESS_COOKIE, opts);
  reply.clearCookie(REFRESH_COOKIE, opts);
}

function issueSessionTokens(
  userId: string,
  email: string,
  ipAddress: string,
  userAgent: string | undefined,
  existingFamily?: string
) {
  const db = getDb();
  const sid = newId('ses');
  const refreshToken = generateOpaqueToken(36);
  const refreshHash = hashOpaqueToken(refreshToken);
  const family = existingFamily ?? newId('fam');
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlSeconds * 1000).toISOString();

  db.prepare(
    `INSERT INTO auth_sessions
      (id, user_id, refresh_token_hash, token_family, user_agent, ip_address, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sid, userId, refreshHash, family, (userAgent ?? '').slice(0, 300), ipAddress, expiresAt, nowIso());

  const accessToken = signAccessToken({ sub: userId, email, sid });
  return { sid, accessToken, refreshToken, expiresAt };
}

function serializeUserRow(u: {
  id: string;
  email: string;
  name: string;
  bio?: string | null;
  avatar_url?: string | null;
  theme_preference?: string | null;
  sound_enabled?: number | null;
  shortcuts_enabled?: number | null;
  email_notifications?: number | null;
  mfa_enabled?: number | null;
  email_verified?: number | null;
  google_sub?: string | null;
}) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    bio: u.bio ?? '',
    avatarUrl: u.avatar_url ?? '',
    themePreference: u.theme_preference ?? 'system',
    soundEnabled: u.sound_enabled !== 0,
    shortcutsEnabled: u.shortcuts_enabled !== 0,
    emailNotifications: u.email_notifications !== 0,
    mfaEnabled: Boolean(u.mfa_enabled),
    emailVerified: Boolean(u.email_verified),
    authProvider: u.google_sub ? 'google' : 'password',
  };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const authLimiter = createRateLimiter('auth', config.rateLimitAuthMax);

  // Public auth provider metadata (never leaks secrets)
  app.get('/api/v1/auth/providers', async (_request, reply) => {
    return ok(reply, {
      googleEnabled: Boolean(config.googleClientId && config.googleClientSecret),
      recaptchaEnabled: Boolean(config.recaptchaSecretKey),
      resendEnabled: Boolean(config.resendApiKey),
    });
  });

  app.post('/api/v1/auth/register', { preHandler: authLimiter }, async (request, reply) => {
    const input = registerSchema.parse(request.body);
    const captcha = await verifyRecaptchaV2(input.recaptchaToken, request.ip);
    if (!captcha.success) {
      throw Errors.validation(captcha.reason || 'reCAPTCHA verification failed');
    }

    const db = getDb();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(input.email);
    if (existing) {
      throw Errors.conflict('An account with this email already exists');
    }

    const passwordHash = await hashPassword(input.password);
    const userId = newId('usr');
    const orgId = newId('org');
    const memId = newId('mem');
    const orgName = input.organizationName ?? `${input.name}'s Workspace`;
    const baseSlug = slugify(orgName);
    const slugTaken = db.prepare(`SELECT id FROM organizations WHERE slug = ?`).get(baseSlug);
    const orgSlug = slugTaken ? `${baseSlug}-${userId.slice(-4).toLowerCase()}` : baseSlug;
    const ts = nowIso();
    const verificationCode = String(crypto.randomInt(100000, 1000000));
    const codeExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO users (id, email, name, password_hash, bio, theme_preference, sound_enabled, shortcuts_enabled, email_notifications, mfa_enabled, email_verified, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, '', 'system', 1, 1, 1, 0, 0, 0, ?, ?)`
      ).run(userId, input.email, input.name, passwordHash, ts, ts);

      db.prepare(
        `INSERT INTO email_verifications (id, user_id, code_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(newId('evf'), userId, hashOpaqueToken(verificationCode), codeExpiresAt, ts);

      db.prepare(
        `INSERT INTO organizations (id, name, slug, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, 0, ?, ?)`
      ).run(orgId, orgName, orgSlug, ts, ts);

      db.prepare(
        `INSERT INTO memberships (id, organization_id, user_id, role, created_at)
         VALUES (?, ?, ?, 'owner', ?)`
      ).run(memId, orgId, userId, ts);

      writeAuditLog(db, {
        organizationId: orgId,
        actorId: userId,
        action: 'auth.register',
        resourceType: 'user',
        resourceId: userId,
        ipAddress: request.ip,
      });
    });

    const tokens = issueSessionTokens(userId, input.email, request.ip, request.headers['user-agent']);
    setAuthCookies(reply, tokens.accessToken, tokens.refreshToken);

    // Fire-and-forget welcome & 6-digit verification email via Resend
    void sendWelcomeEmail(input.email, input.name);
    void sendVerificationCodeEmail({ to: input.email, name: input.name, code: verificationCode });

    return ok(
      reply,
      {
        accessToken: tokens.accessToken,
        user: serializeUserRow({ id: userId, email: input.email, name: input.name, mfa_enabled: 0, email_verified: 0 }),
        organizations: [{ id: orgId, name: orgName, slug: orgSlug, logoUrl: '', role: 'owner', isDemo: false }],
        ...(config.isProd ? {} : { devOnlyVerificationCode: verificationCode }),
      },
      201
    );
  });

  app.post('/api/v1/auth/login', { preHandler: authLimiter }, async (request, reply) => {
    const input = loginSchema.parse(request.body);
    const captcha = await verifyRecaptchaV2(input.recaptchaToken, request.ip);
    if (!captcha.success) {
      throw Errors.validation(captcha.reason || 'reCAPTCHA verification failed');
    }

    const db = getDb();
    const user = db
      .prepare(
        `SELECT id, email, name, bio, avatar_url, theme_preference, sound_enabled, shortcuts_enabled, email_notifications, password_hash, mfa_enabled, email_verified, google_sub, mfa_secret_enc
         FROM users WHERE email = ?`
      )
      .get(input.email) as
      | {
          id: string;
          email: string;
          name: string;
          bio: string;
          avatar_url: string | null;
          theme_preference: string;
          sound_enabled: number;
          shortcuts_enabled: number;
          email_notifications: number;
          password_hash: string;
          mfa_enabled: number;
          email_verified: number;
          google_sub: string | null;
          mfa_secret_enc: string | null;
        }
      | undefined;

    if (user?.google_sub) {
      writeAuditLog(db, {
        actorId: user.id,
        action: 'auth.login_blocked_google_account',
        resourceType: 'user',
        resourceId: user.id,
        ipAddress: request.ip,
        metadata: { email: input.email },
      });
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'This email is linked to Google Sign-In. Please click "Continue with Google" to log in.',
        403
      );
    }

    if (!user || !(await verifyPassword(input.password, user.password_hash))) {
      writeAuditLog(db, {
        action: 'auth.login_failed',
        resourceType: 'user',
        ipAddress: request.ip,
        metadata: { email: input.email },
      });
      throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 'Invalid email or password', 401);
    }

    if (user.mfa_enabled && user.mfa_secret_enc) {
      if (!input.totpCode) {
        throw new AppError(ERROR_CODES.MFA_REQUIRED, 'Two-factor authentication code is required', 401);
      }
      if (!verifyTotpCode(decryptSecret(user.mfa_secret_enc), input.totpCode)) {
        throw new AppError(ERROR_CODES.MFA_INVALID, 'Invalid authenticator code', 401);
      }
    }

    const memberships = db
      .prepare(
        `SELECT o.id, o.name, o.slug, o.logo_url, o.is_demo, m.role
         FROM memberships m
         JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = ?
         ORDER BY m.created_at ASC`
      )
      .all(user.id) as Array<{ id: string; name: string; slug: string; logo_url: string; is_demo: number; role: string }>;

    const tokens = issueSessionTokens(user.id, user.email, request.ip, request.headers['user-agent']);
    setAuthCookies(reply, tokens.accessToken, tokens.refreshToken);

    writeAuditLog(db, {
      organizationId: memberships[0]?.id ?? null,
      actorId: user.id,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: tokens.sid,
      ipAddress: request.ip,
    });

    return ok(reply, {
      accessToken: tokens.accessToken,
      user: serializeUserRow(user),
      organizations: memberships.map((m) => ({
        id: m.id,
        name: m.name,
        slug: m.slug,
        logoUrl: m.logo_url || '',
        role: m.role,
        isDemo: Boolean(m.is_demo),
      })),
    });
  });

  // === Google OAuth 2.0 Consent Screen Flow ===
  app.get('/api/v1/auth/google/start', async (request, reply) => {
    const query = request.query as { next?: string };
    const safeNext = sanitizeNextPath(query.next);

    if (!config.googleClientId || !config.googleClientSecret) {
      return reply.redirect(
        `${config.siteUrl}/login?error=${encodeURIComponent(
          'Google OAuth is not configured yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.'
        )}&next=${encodeURIComponent(safeNext)}`
      );
    }

    const state = generateOpaqueToken(24);
    const cookieOpts = {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: config.cookieSecure,
      path: '/',
      maxAge: 600,
    };
    reply.setCookie(OAUTH_STATE_COOKIE, state, cookieOpts);
    reply.setCookie(OAUTH_NEXT_COOKIE, safeNext, cookieOpts);

    const params = new URLSearchParams({
      client_id: config.googleClientId,
      redirect_uri: config.googleCallbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      access_type: 'offline',
      prompt: 'consent',
    });

    return reply.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  app.get('/api/v1/auth/google/callback', async (request, reply) => {
    const query = request.query as { code?: string; state?: string; error?: string };
    const savedState = request.cookies?.[OAUTH_STATE_COOKIE];
    const safeNext = sanitizeNextPath(request.cookies?.[OAUTH_NEXT_COOKIE]);
    reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
    reply.clearCookie(OAUTH_NEXT_COOKIE, { path: '/' });

    if (query.error) {
      return reply.redirect(`${config.siteUrl}/login?error=${encodeURIComponent('Google sign-in was cancelled.')}&next=${encodeURIComponent(safeNext)}`);
    }

    if (!query.code || !query.state || !savedState) {
      return reply.redirect(`${config.siteUrl}/login?error=${encodeURIComponent('Invalid OAuth callback state.')}`);
    }

    const expectedBuf = Buffer.from(savedState);
    const actualBuf = Buffer.from(query.state);
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      return reply.redirect(`${config.siteUrl}/login?error=${encodeURIComponent('OAuth CSRF state check failed.')}`);
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: query.code,
          client_id: config.googleClientId,
          client_secret: config.googleClientSecret,
          redirect_uri: config.googleCallbackUrl,
          grant_type: 'authorization_code',
        }).toString(),
      });
      if (!tokenRes.ok) throw new Error('Google token exchange failed');
      const tokenData = (await tokenRes.json()) as { id_token?: string; access_token?: string };
      if (!tokenData.access_token) throw new Error('Missing access token');

      const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!infoRes.ok) throw new Error('Failed to read Google profile');
      const profile = (await infoRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };
      if (!profile.sub || !profile.email || profile.email_verified === false) {
        throw new Error('Google account email is missing or unverified');
      }

      const email = profile.email.toLowerCase().trim();
      const db = getDb();
      let user = db
        .prepare(`SELECT id, email, name FROM users WHERE google_sub = ? OR email = ?`)
        .get(profile.sub, email) as { id: string; email: string; name: string } | undefined;

      const ts = nowIso();
      if (!user) {
        const userId = newId('usr');
        const orgId = newId('org');
        const name = (profile.name || email.split('@')[0] || 'Developer').slice(0, 80);
        const randomPwd = await hashPassword(generateOpaqueToken(32));
        const slug = `${slugify(name)}-${userId.slice(-4).toLowerCase()}`;
        const safePic = profile.picture?.startsWith('https://') ? profile.picture.slice(0, 500) : null;

        withTransaction(db, () => {
          db.prepare(
            `INSERT INTO users (id, email, name, password_hash, bio, avatar_url, google_sub, theme_preference, sound_enabled, shortcuts_enabled, email_notifications, mfa_enabled, email_verified, is_demo, created_at, updated_at)
             VALUES (?, ?, ?, ?, '', ?, ?, 'system', 1, 1, 1, 0, 1, 0, ?, ?)`
          ).run(userId, email, name, randomPwd, safePic, profile.sub!, ts, ts);
          db.prepare(
            `INSERT INTO organizations (id, name, slug, is_demo, created_at, updated_at)
             VALUES (?, ?, ?, 0, ?, ?)`
          ).run(orgId, `${name}'s Workspace`, slug, ts, ts);
          db.prepare(
            `INSERT INTO memberships (id, organization_id, user_id, role, created_at)
             VALUES (?, ?, ?, 'owner', ?)`
          ).run(newId('mem'), orgId, userId, ts);
        });
        user = { id: userId, email, name };
        void sendWelcomeEmail(email, name);
      } else {
        db.prepare(`UPDATE users SET google_sub = ?, email_verified = 1, updated_at = ? WHERE id = ?`).run(profile.sub, ts, user.id);
      }

      const tokens = issueSessionTokens(user.id, user.email, request.ip, request.headers['user-agent']);
      setAuthCookies(reply, tokens.accessToken, tokens.refreshToken);

      const exchangeCode = generateOpaqueToken(24);
      db.prepare(
        `INSERT INTO oauth_exchanges (id, code_hash, user_id, session_id, access_token, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newId('oex'),
        hashOpaqueToken(exchangeCode),
        user.id,
        tokens.sid,
        tokens.accessToken,
        new Date(Date.now() + 60_000).toISOString(),
        nowIso()
      );

      writeAuditLog(db, {
        actorId: user.id,
        action: 'auth.google_login',
        resourceType: 'session',
        resourceId: tokens.sid,
        ipAddress: request.ip,
      });

      return reply.redirect(
        `${config.siteUrl}/auth/callback?code=${encodeURIComponent(exchangeCode)}&next=${encodeURIComponent(safeNext)}`
      );
    } catch {
      return reply.redirect(
        `${config.siteUrl}/login?error=${encodeURIComponent('Google sign-in failed. Please try again.')}`
      );
    }
  });

  app.post('/api/v1/auth/google/exchange', { preHandler: authLimiter }, async (request, reply) => {
    const body = request.body as { code?: string };
    if (!body?.code || typeof body.code !== 'string') {
      throw Errors.validation('Exchange code is required');
    }

    const db = getDb();
    const row = db
      .prepare(
        `SELECT id, user_id, access_token, expires_at, used_at
         FROM oauth_exchanges WHERE code_hash = ?`
      )
      .get(hashOpaqueToken(body.code)) as
      | { id: string; user_id: string; access_token: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!row || row.used_at || row.expires_at < nowIso()) {
      throw Errors.unauthorized('Google sign-in session expired. Please try again.');
    }

    db.prepare(`UPDATE oauth_exchanges SET used_at = ? WHERE id = ?`).run(nowIso(), row.id);

    const userRow = db
      .prepare(
        `SELECT id, email, name, bio, avatar_url, theme_preference, sound_enabled, shortcuts_enabled, email_notifications, mfa_enabled, email_verified, google_sub
         FROM users WHERE id = ?`
      )
      .get(row.user_id) as Record<string, unknown> | undefined;

    if (!userRow) {
      throw Errors.unauthorized('User not found');
    }

    const memberships = db
      .prepare(
        `SELECT o.id, o.name, o.slug, o.logo_url, o.is_demo, m.role
         FROM memberships m
         JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = ?
         ORDER BY m.created_at ASC`
      )
      .all(row.user_id) as Array<{
        id: string;
        name: string;
        slug: string;
        logo_url: string;
        is_demo: number;
        role: 'owner' | 'admin' | 'developer' | 'viewer';
      }>;

    return ok(reply, {
      accessToken: row.access_token,
      user: serializeUserRow(userRow as Parameters<typeof serializeUserRow>[0]),
      organizations: memberships.map((m) => ({
        id: m.id,
        name: m.name,
        slug: m.slug,
        logoUrl: m.logo_url || '',
        role: m.role,
        isDemo: Boolean(m.is_demo),
        permissions: getPermissionsForRole(m.role),
      })),
    });
  });

  app.post('/api/v1/auth/refresh', { preHandler: authLimiter }, async (request, reply) => {
    const rawRefresh = request.cookies?.[REFRESH_COOKIE];
    if (!rawRefresh) throw Errors.unauthorized('Refresh token missing');

    const db = getDb();
    const tokenHash = hashOpaqueToken(rawRefresh);
    const session = db
      .prepare(
        `SELECT s.id, s.user_id, s.token_family, s.expires_at, s.revoked_at, u.email
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.refresh_token_hash = ?`
      )
      .get(tokenHash) as
      | {
          id: string;
          user_id: string;
          token_family: string;
          expires_at: string;
          revoked_at: string | null;
          email: string;
        }
      | undefined;

    if (!session) {
      clearAuthCookies(reply);
      throw Errors.unauthorized('Invalid refresh token');
    }

    if (session.revoked_at) {
      db.prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE token_family = ? AND revoked_at IS NULL`).run(
        nowIso(),
        session.token_family
      );
      clearAuthCookies(reply);
      writeAuditLog(db, {
        actorId: session.user_id,
        action: 'auth.refresh_reuse_detected',
        resourceType: 'session',
        resourceId: session.id,
        ipAddress: request.ip,
      });
      throw new AppError(ERROR_CODES.SESSION_EXPIRED, 'Session invalidated due to token reuse', 401);
    }

    if (session.expires_at < nowIso()) {
      clearAuthCookies(reply);
      throw new AppError(ERROR_CODES.SESSION_EXPIRED, 'Refresh token expired', 401);
    }

    db.prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE id = ?`).run(nowIso(), session.id);
    const tokens = issueSessionTokens(
      session.user_id,
      session.email,
      request.ip,
      request.headers['user-agent'],
      session.token_family
    );
    setAuthCookies(reply, tokens.accessToken, tokens.refreshToken);
    return ok(reply, { accessToken: tokens.accessToken });
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const db = getDb();
    const rawRefresh = request.cookies?.[REFRESH_COOKIE];
    if (rawRefresh) {
      db.prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE refresh_token_hash = ?`).run(
        nowIso(),
        hashOpaqueToken(rawRefresh)
      );
    }
    clearAuthCookies(reply);
    return ok(reply, { loggedOut: true });
  });

  app.get('/api/v1/auth/me', { preHandler: requireAuth }, async (request, reply) => {
    const db = getDb();
    const userRow = db
      .prepare(
        `SELECT id, email, name, bio, avatar_url, theme_preference, sound_enabled, shortcuts_enabled, email_notifications, mfa_enabled, email_verified, google_sub
         FROM users WHERE id = ?`
      )
      .get(request.authUser!.id) as Record<string, unknown>;

    const memberships = db
      .prepare(
        `SELECT o.id, o.name, o.slug, o.logo_url, o.is_demo, m.role
         FROM memberships m
         JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = ?
         ORDER BY m.created_at ASC`
      )
      .all(request.authUser!.id) as Array<{
        id: string;
        name: string;
        slug: string;
        logo_url: string;
        is_demo: number;
        role: 'owner' | 'admin' | 'developer' | 'viewer';
      }>;

    return ok(reply, {
      user: serializeUserRow(userRow as Parameters<typeof serializeUserRow>[0]),
      organizations: memberships.map((m) => ({
        id: m.id,
        name: m.name,
        slug: m.slug,
        logoUrl: m.logo_url || '',
        role: m.role,
        isDemo: Boolean(m.is_demo),
        permissions: getPermissionsForRole(m.role),
      })),
    });
  });

  app.patch('/api/v1/auth/profile', { preHandler: requireAuth }, async (request, reply) => {
    const input = updateProfileSchema.parse(request.body);
    const db = getDb();
    const sets: string[] = [];
    const params: Array<string | number | null> = [];

    if (input.name !== undefined) { sets.push('name = ?'); params.push(input.name); }
    if (input.bio !== undefined) { sets.push('bio = ?'); params.push(input.bio); }
    if (input.avatarUrl !== undefined) { sets.push('avatar_url = ?'); params.push(input.avatarUrl || null); }
    if (input.themePreference !== undefined) { sets.push('theme_preference = ?'); params.push(input.themePreference); }
    if (input.soundEnabled !== undefined) { sets.push('sound_enabled = ?'); params.push(input.soundEnabled ? 1 : 0); }
    if (input.shortcutsEnabled !== undefined) { sets.push('shortcuts_enabled = ?'); params.push(input.shortcutsEnabled ? 1 : 0); }
    if (input.emailNotifications !== undefined) { sets.push('email_notifications = ?'); params.push(input.emailNotifications ? 1 : 0); }

    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(nowIso());
      params.push(request.authUser!.id);
      db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params);
      writeAuditLog(db, {
        actorId: request.authUser!.id,
        action: 'profile.updated',
        resourceType: 'user',
        resourceId: request.authUser!.id,
        ipAddress: request.ip,
      });
    }

    const updated = db
      .prepare(
        `SELECT id, email, name, bio, avatar_url, theme_preference, sound_enabled, shortcuts_enabled, email_notifications, mfa_enabled
         FROM users WHERE id = ?`
      )
      .get(request.authUser!.id) as Record<string, unknown>;

    return ok(reply, { user: serializeUserRow(updated as Parameters<typeof serializeUserRow>[0]) });
  });

  app.post(
    '/api/v1/auth/avatar',
    { bodyLimit: 4 * 1024 * 1024, preHandler: requireAuth },
    async (request, reply) => {
      const input = uploadAvatarSchema.parse(request.body);
      const data = Buffer.from(input.contentBase64, 'base64');
      if (data.byteLength === 0 || data.byteLength > 2 * 1024 * 1024) {
        throw Errors.payloadTooLarge('Avatar image must be under 2 MiB');
      }

      const extMap: Record<string, string> = {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
      };
      const ext = extMap[input.mimeType] ?? 'png';
      const fileId = `${request.authUser!.id}-${Date.now()}.${ext}`;
      const objectKey = `avatars/${fileId}`;
      await objectStorage.putObject(objectKey, data);

      const avatarUrl = `/api/v1/avatars/${fileId}`;
      const db = getDb();
      db.prepare(`UPDATE users SET avatar_url = ?, updated_at = ? WHERE id = ?`).run(
        avatarUrl,
        nowIso(),
        request.authUser!.id
      );

      return ok(reply, { avatarUrl }, 201);
    }
  );

  app.get('/api/v1/avatars/:fileId', async (request, reply) => {
    const { fileId } = request.params as { fileId: string };
    if (!/^[A-Za-z0-9_-]+-\d+\.(png|jpg|webp)$/.test(fileId)) {
      throw Errors.notFound('Avatar not found');
    }
    const bytes = await objectStorage.getObject(`avatars/${fileId}`);
    if (!bytes) throw Errors.notFound('Avatar not found');
    const mime = fileId.endsWith('.jpg') ? 'image/jpeg' : fileId.endsWith('.webp') ? 'image/webp' : 'image/png';
    return reply
      .header('Content-Type', mime)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'public, max-age=86400')
      .send(bytes);
  });

  app.get('/api/v1/auth/sessions', { preHandler: requireAuth }, async (request, reply) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, user_agent, ip_address, expires_at, revoked_at, created_at
         FROM auth_sessions WHERE user_id = ?
         ORDER BY created_at DESC LIMIT 20`
      )
      .all(request.authUser!.id) as Array<{
        id: string;
        user_agent: string;
        ip_address: string;
        expires_at: string;
        revoked_at: string | null;
        created_at: string;
      }>;
    return ok(
      reply,
      rows.map((s) => ({
        id: s.id,
        userAgent: s.user_agent,
        ipAddress: s.ip_address,
        expiresAt: s.expires_at,
        revokedAt: s.revoked_at,
        createdAt: s.created_at,
        current: s.id === request.authUser!.sessionId,
      }))
    );
  });

  app.delete('/api/v1/auth/sessions/:sessionId', { preHandler: requireAuth }, async (request, reply) => {
    const { sessionId } = request.params as { sessionId: string };
    const db = getDb();
    const r = db
      .prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND user_id = ?`)
      .run(nowIso(), sessionId, request.authUser!.id);
    if (r.changes === 0) throw Errors.notFound('Session not found');
    return ok(reply, { revoked: true });
  });

  app.post('/api/v1/auth/mfa/setup', { preHandler: requireAuth }, async (request, reply) => {
    const secret = generateTotpSecret();
    const db = getDb();
    db.prepare(`UPDATE users SET mfa_secret_enc = ?, updated_at = ? WHERE id = ?`).run(
      encryptSecret(secret),
      nowIso(),
      request.authUser!.id
    );
    const otpauthUrl = `otpauth://totp/BugSnap:${encodeURIComponent(request.authUser!.email)}?secret=${secret}&issuer=BugSnap`;
    return ok(reply, { secret, otpauthUrl });
  });

  app.post('/api/v1/auth/mfa/enable', { preHandler: requireAuth }, async (request, reply) => {
    const { code } = mfaVerifySchema.parse(request.body);
    const db = getDb();
    const row = db.prepare(`SELECT mfa_secret_enc FROM users WHERE id = ?`).get(request.authUser!.id) as
      | { mfa_secret_enc: string | null }
      | undefined;
    if (!row?.mfa_secret_enc) throw Errors.validation('Run MFA setup first before enabling');
    if (!verifyTotpCode(decryptSecret(row.mfa_secret_enc), code)) {
      throw new AppError(ERROR_CODES.MFA_INVALID, 'Invalid 6-digit verification code', 400);
    }
    db.prepare(`UPDATE users SET mfa_enabled = 1, updated_at = ? WHERE id = ?`).run(nowIso(), request.authUser!.id);
    writeAuditLog(db, {
      actorId: request.authUser!.id,
      action: 'auth.mfa_enabled',
      resourceType: 'user',
      resourceId: request.authUser!.id,
      ipAddress: request.ip,
    });
    return ok(reply, { mfaEnabled: true });
  });

  app.post('/api/v1/auth/mfa/disable', { preHandler: requireAuth }, async (request, reply) => {
    const { code } = mfaVerifySchema.parse(request.body);
    const db = getDb();
    const row = db.prepare(`SELECT mfa_secret_enc, mfa_enabled FROM users WHERE id = ?`).get(request.authUser!.id) as
      | { mfa_secret_enc: string | null; mfa_enabled: number }
      | undefined;
    if (!row?.mfa_enabled || !row.mfa_secret_enc) return ok(reply, { mfaEnabled: false });
    if (!verifyTotpCode(decryptSecret(row.mfa_secret_enc), code)) {
      throw new AppError(ERROR_CODES.MFA_INVALID, 'Invalid 6-digit verification code', 400);
    }
    db.prepare(`UPDATE users SET mfa_enabled = 0, mfa_secret_enc = NULL, updated_at = ? WHERE id = ?`).run(
      nowIso(),
      request.authUser!.id
    );
    return ok(reply, { mfaEnabled: false });
  });

  app.post('/api/v1/auth/verify-email', { preHandler: [requireAuth, authLimiter] }, async (request, reply) => {
    const { code } = verifyEmailSchema.parse(request.body);
    const db = getDb();
    const record = db
      .prepare(
        `SELECT id, expires_at, used_at FROM email_verifications
         WHERE user_id = ? AND code_hash = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(request.authUser!.id, hashOpaqueToken(code)) as
      | { id: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!record || record.used_at || record.expires_at < nowIso()) {
      throw Errors.validation('Verification code is invalid or expired');
    }

    const ts = nowIso();
    withTransaction(db, () => {
      db.prepare(`UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?`).run(ts, request.authUser!.id);
      db.prepare(`UPDATE email_verifications SET used_at = ? WHERE id = ?`).run(ts, record.id);
      writeAuditLog(db, {
        actorId: request.authUser!.id,
        action: 'auth.email_verified',
        resourceType: 'user',
        resourceId: request.authUser!.id,
        ipAddress: request.ip,
      });
    });

    return ok(reply, { emailVerified: true });
  });

  app.post('/api/v1/auth/verify-email/resend', { preHandler: [requireAuth, authLimiter] }, async (request, reply) => {
    const db = getDb();
    const userRow = db
      .prepare(`SELECT id, email, name, email_verified FROM users WHERE id = ?`)
      .get(request.authUser!.id) as { id: string; email: string; name: string; email_verified: number } | undefined;
    if (!userRow) throw Errors.notFound('User not found');
    if (userRow.email_verified) {
      return ok(reply, { emailVerified: true, alreadyVerified: true });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    db.prepare(
      `INSERT INTO email_verifications (id, user_id, code_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(newId('evf'), userRow.id, hashOpaqueToken(code), expiresAt, nowIso());

    const emailRes = await sendVerificationCodeEmail({ to: userRow.email, name: userRow.name, code });
    return ok(reply, {
      sent: emailRes.sent,
      ...(config.isProd ? {} : { devOnlyVerificationCode: code }),
    });
  });

  app.post('/api/v1/auth/password-reset/request', { preHandler: authLimiter }, async (request, reply) => {
    const { email, recaptchaToken } = passwordResetRequestSchema.parse(request.body);
    const captcha = await verifyRecaptchaV2(recaptchaToken, request.ip);
    if (!captcha.success) {
      throw Errors.validation(captcha.reason || 'reCAPTCHA verification failed');
    }

    const db = getDb();
    const user = db.prepare(`SELECT id, email, name, google_sub FROM users WHERE email = ?`).get(email) as
      | { id: string; email: string; name: string; google_sub: string | null }
      | undefined;

    let devResetToken: string | undefined;
    if (user && !user.google_sub) {
      const token = generateOpaqueToken(32);
      db.prepare(
        `INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(newId('pwr'), user.id, hashOpaqueToken(token), new Date(Date.now() + 30 * 60_000).toISOString(), nowIso());

      const resetUrl = `${config.siteUrl}/reset-password?token=${encodeURIComponent(token)}`;
      void sendPasswordResetEmail({ to: user.email, name: user.name, resetUrl });
      writeAuditLog(db, {
        actorId: user.id,
        action: 'auth.password_reset_requested',
        resourceType: 'user',
        resourceId: user.id,
        ipAddress: request.ip,
      });
      if (!config.isProd) devResetToken = token;
    }

    return ok(reply, {
      message: 'If an account matches that email, password recovery instructions have been sent.',
      ...(devResetToken ? { devOnlyResetToken: devResetToken } : {}),
    });
  });

  app.post('/api/v1/auth/password-reset/confirm', { preHandler: authLimiter }, async (request, reply) => {
    const { token, newPassword } = passwordResetConfirmSchema.parse(request.body);
    const db = getDb();
    const reset = db
      .prepare(`SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?`)
      .get(hashOpaqueToken(token)) as
      | { id: string; user_id: string; expires_at: string; used_at: string | null }
      | undefined;
    if (!reset || reset.used_at || reset.expires_at < nowIso()) {
      throw Errors.validation('Reset token is invalid or expired');
    }
    const newHash = await hashPassword(newPassword);
    withTransaction(db, () => {
      db.prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`).run(newHash, nowIso(), reset.user_id);
      db.prepare(`UPDATE password_resets SET used_at = ? WHERE id = ?`).run(nowIso(), reset.id);
      db.prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).run(nowIso(), reset.user_id);
    });
    return ok(reply, { updated: true });
  });
}
