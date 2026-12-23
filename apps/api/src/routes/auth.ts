import crypto from 'node:crypto';
import { FastifyInstance, FastifyReply } from 'fastify';
import {
  ERROR_CODES,
  AppError,
  Errors,
  Role,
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
import { getDb, nowIso } from '../db/database.js';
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

async function issueSessionTokens(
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

  await db.collection('auth_sessions').insertOne({
    id: sid,
    user_id: userId,
    refresh_token_hash: refreshHash,
    token_family: family,
    user_agent: (userAgent ?? '').slice(0, 300),
    ip_address: ipAddress,
    expires_at: expiresAt,
    revoked_at: null,
    created_at: nowIso(),
  });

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
  sound_enabled?: number | boolean | null;
  shortcuts_enabled?: number | boolean | null;
  email_notifications?: number | boolean | null;
  mfa_enabled?: number | boolean | null;
  email_verified?: number | boolean | null;
  google_sub?: string | null;
}) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    bio: u.bio ?? '',
    avatarUrl: u.avatar_url ?? '',
    themePreference: u.theme_preference ?? 'system',
    soundEnabled: u.sound_enabled !== 0 && u.sound_enabled !== false,
    shortcutsEnabled: u.shortcuts_enabled !== 0 && u.shortcuts_enabled !== false,
    emailNotifications: u.email_notifications !== 0 && u.email_notifications !== false,
    mfaEnabled: Boolean(u.mfa_enabled),
    emailVerified: Boolean(u.email_verified),
    authProvider: u.google_sub ? 'google' : 'password',
  };
}

async function loadUserOrganizations(userId: string, withPermissions = false) {
  const db = getDb();
  const memberships = (await db
    .collection('memberships')
    .find({ user_id: userId })
    .sort({ created_at: 1 })
    .toArray()) as Array<{ organization_id: string; role: Role }>;

  const orgIds = memberships.map((m) => m.organization_id);
  const orgs =
    orgIds.length > 0
      ? ((await db
          .collection('organizations')
          .find({ id: { $in: orgIds } })
          .toArray()) as Array<{ id: string; name: string; slug: string; logo_url: string; is_demo: number }>)
      : [];
  const orgMap = new Map(orgs.map((o) => [o.id, o]));

  return memberships
    .map((m) => {
      const o = orgMap.get(m.organization_id);
      if (!o) return null;
      return {
        id: o.id,
        name: o.name,
        slug: o.slug,
        logoUrl: o.logo_url || '',
        role: m.role,
        isDemo: Boolean(o.is_demo),
        ...(withPermissions ? { permissions: getPermissionsForRole(m.role) } : {}),
      };
    })
    .filter(Boolean);
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const authLimiter = createRateLimiter('auth', config.rateLimitAuthMax);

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
    const existing = await db.collection('users').findOne({ email: input.email });
    if (existing) {
      throw Errors.conflict('An account with this email already exists');
    }

    const passwordHash = await hashPassword(input.password);
    const userId = newId('usr');
    const orgId = newId('org');
    const memId = newId('mem');
    const orgName = input.organizationName ?? `${input.name}'s Workspace`;
    const baseSlug = slugify(orgName);
    const slugTaken = await db.collection('organizations').findOne({ slug: baseSlug });
    const orgSlug = slugTaken ? `${baseSlug}-${userId.slice(-4).toLowerCase()}` : baseSlug;
    const ts = nowIso();
    const verificationCode = String(crypto.randomInt(100000, 1000000));
    const codeExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

    await db.collection('users').insertOne({
      id: userId,
      email: input.email,
      name: input.name,
      password_hash: passwordHash,
      bio: '',
      avatar_url: null,
      theme_preference: 'system',
      sound_enabled: 1,
      shortcuts_enabled: 1,
      email_notifications: 1,
      mfa_enabled: 0,
      mfa_secret_enc: null,
      email_verified: 0,
      is_demo: 0,
      created_at: ts,
      updated_at: ts,
    });

    await db.collection('email_verifications').insertOne({
      id: newId('evf'),
      user_id: userId,
      code_hash: hashOpaqueToken(verificationCode),
      expires_at: codeExpiresAt,
      used_at: null,
      created_at: ts,
    });

    await db.collection('organizations').insertOne({
      id: orgId,
      name: orgName,
      slug: orgSlug,
      logo_url: '',
      is_demo: 0,
      created_at: ts,
      updated_at: ts,
    });

    await db.collection('memberships').insertOne({
      id: memId,
      organization_id: orgId,
      user_id: userId,
      role: 'owner',
      created_at: ts,
    });

    await writeAuditLog(db, {
      organizationId: orgId,
      actorId: userId,
      action: 'auth.register',
      resourceType: 'user',
      resourceId: userId,
      ipAddress: request.ip,
    });

    const tokens = await issueSessionTokens(userId, input.email, request.ip, request.headers['user-agent']);
    setAuthCookies(reply, tokens.accessToken, tokens.refreshToken);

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
    const user = (await db.collection('users').findOne({ email: input.email })) as {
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
      google_sub?: string | null;
      mfa_secret_enc: string | null;
    } | null;

    if (user?.google_sub) {
      await writeAuditLog(db, {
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
      await writeAuditLog(db, {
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

    const organizations = await loadUserOrganizations(user.id);
    const tokens = await issueSessionTokens(user.id, user.email, request.ip, request.headers['user-agent']);
    setAuthCookies(reply, tokens.accessToken, tokens.refreshToken);

    await writeAuditLog(db, {
      organizationId: (organizations[0] as { id?: string } | undefined)?.id ?? null,
      actorId: user.id,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: tokens.sid,
      ipAddress: request.ip,
    });

    return ok(reply, {
      accessToken: tokens.accessToken,
      user: serializeUserRow(user),
      organizations,
    });
  });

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
      return reply.redirect(
        `${config.siteUrl}/login?error=${encodeURIComponent('Google sign-in was cancelled.')}&next=${encodeURIComponent(safeNext)}`
      );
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
      let user = (await db.collection('users').findOne({
        $or: [{ google_sub: profile.sub }, { email }],
      })) as { id: string; email: string; name: string } | null;

      const ts = nowIso();
      if (!user) {
        const userId = newId('usr');
        const orgId = newId('org');
        const name = (profile.name || email.split('@')[0] || 'Developer').slice(0, 80);
        const randomPwd = await hashPassword(generateOpaqueToken(32));
        const slug = `${slugify(name)}-${userId.slice(-4).toLowerCase()}`;
        const safePic = profile.picture?.startsWith('https://') ? profile.picture.slice(0, 500) : null;

        await db.collection('users').insertOne({
          id: userId,
          email,
          name,
          password_hash: randomPwd,
          bio: '',
          avatar_url: safePic,
          google_sub: profile.sub,
          theme_preference: 'system',
          sound_enabled: 1,
          shortcuts_enabled: 1,
          email_notifications: 1,
          mfa_enabled: 0,
          mfa_secret_enc: null,
          email_verified: 1,
          is_demo: 0,
          created_at: ts,
          updated_at: ts,
        });
        await db.collection('organizations').insertOne({
          id: orgId,
          name: `${name}'s Workspace`,
          slug,
          logo_url: '',
          is_demo: 0,
          created_at: ts,
          updated_at: ts,
        });
        await db.collection('memberships').insertOne({
          id: newId('mem'),
          organization_id: orgId,
          user_id: userId,
          role: 'owner',
          created_at: ts,
        });

        user = { id: userId, email, name };
        void sendWelcomeEmail(email, name);
      } else {
        await db.collection('users').updateOne(
          { id: user.id },
          { $set: { google_sub: profile.sub, email_verified: 1, updated_at: ts } }
        );
      }

      const tokens = await issueSessionTokens(user.id, user.email, request.ip, request.headers['user-agent']);
      setAuthCookies(reply, tokens.accessToken, tokens.refreshToken);

      const exchangeCode = generateOpaqueToken(24);
      await db.collection('oauth_exchanges').insertOne({
        id: newId('oex'),
        code_hash: hashOpaqueToken(exchangeCode),
        user_id: user.id,
        session_id: tokens.sid,
        access_token: tokens.accessToken,
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        used_at: null,
        created_at: nowIso(),
      });

      await writeAuditLog(db, {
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
    const row = (await db.collection('oauth_exchanges').findOne({
      code_hash: hashOpaqueToken(body.code),
    })) as { id: string; user_id: string; access_token: string; expires_at: string; used_at: string | null } | null;

    if (!row || row.used_at || row.expires_at < nowIso()) {
      throw Errors.unauthorized('Google sign-in session expired. Please try again.');
    }

    await db.collection('oauth_exchanges').updateOne({ id: row.id }, { $set: { used_at: nowIso() } });

    const userRow = (await db.collection('users').findOne({ id: row.user_id })) as Record<string, unknown> | null;
    if (!userRow) throw Errors.unauthorized('User not found');

    const organizations = await loadUserOrganizations(row.user_id, true);
    return ok(reply, {
      accessToken: row.access_token,
      user: serializeUserRow(userRow as Parameters<typeof serializeUserRow>[0]),
      organizations,
    });
  });

  app.post('/api/v1/auth/refresh', { preHandler: authLimiter }, async (request, reply) => {
    const rawRefresh = request.cookies?.[REFRESH_COOKIE];
    if (!rawRefresh) throw Errors.unauthorized('Refresh token missing');

    const db = getDb();
    const tokenHash = hashOpaqueToken(rawRefresh);
    const session = (await db.collection('auth_sessions').findOne({
      refresh_token_hash: tokenHash,
    })) as { id: string; user_id: string; token_family: string; revoked_at: string | null; expires_at: string } | null;

    if (!session) {
      clearAuthCookies(reply);
      throw Errors.unauthorized('Invalid refresh token');
    }

    if (session.revoked_at) {
      await db.collection('auth_sessions').updateMany(
        { token_family: session.token_family, revoked_at: null },
        { $set: { revoked_at: nowIso() } }
      );
      clearAuthCookies(reply);
      await writeAuditLog(db, {
        actorId: session.user_id,
        action: 'auth.refresh_reuse_detected',
        resourceType: 'session',
        resourceId: session.id,
        ipAddress: request.ip,
      });
      throw Errors.unauthorized('Session reuse detected; all tokens revoked');
    }

    if (session.expires_at < nowIso()) {
      clearAuthCookies(reply);
      throw Errors.unauthorized('Refresh token expired');
    }

    const user = (await db.collection('users').findOne({ id: session.user_id })) as { id: string; email: string } | null;
    if (!user) throw Errors.unauthorized();

    await db.collection('auth_sessions').updateOne({ id: session.id }, { $set: { revoked_at: nowIso() } });

    const rotated = await issueSessionTokens(
      user.id,
      user.email,
      request.ip,
      request.headers['user-agent'],
      session.token_family
    );
    setAuthCookies(reply, rotated.accessToken, rotated.refreshToken);

    return ok(reply, { accessToken: rotated.accessToken });
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const rawRefresh = request.cookies?.[REFRESH_COOKIE];
    if (rawRefresh) {
      const db = getDb();
      await db.collection('auth_sessions').updateOne(
        { refresh_token_hash: hashOpaqueToken(rawRefresh) },
        { $set: { revoked_at: nowIso() } }
      );
    }
    clearAuthCookies(reply);
    return ok(reply, { loggedOut: true });
  });

  app.get('/api/v1/auth/me', { preHandler: requireAuth }, async (request, reply) => {
    const db = getDb();
    const userRow = (await db.collection('users').findOne({ id: request.authUser!.id })) as Record<string, unknown>;
    const organizations = await loadUserOrganizations(request.authUser!.id, true);

    return ok(reply, {
      user: serializeUserRow(userRow as Parameters<typeof serializeUserRow>[0]),
      organizations,
    });
  });

  app.patch('/api/v1/auth/profile', { preHandler: requireAuth }, async (request, reply) => {
    const input = updateProfileSchema.parse(request.body);
    const db = getDb();
    const updateFields: Record<string, unknown> = {};

    if (input.name !== undefined) updateFields.name = input.name;
    if (input.bio !== undefined) updateFields.bio = input.bio;
    if (input.avatarUrl !== undefined) updateFields.avatar_url = input.avatarUrl || null;
    if (input.themePreference !== undefined) updateFields.theme_preference = input.themePreference;
    if (input.soundEnabled !== undefined) updateFields.sound_enabled = input.soundEnabled ? 1 : 0;
    if (input.shortcutsEnabled !== undefined) updateFields.shortcuts_enabled = input.shortcutsEnabled ? 1 : 0;
    if (input.emailNotifications !== undefined) updateFields.email_notifications = input.emailNotifications ? 1 : 0;

    if (Object.keys(updateFields).length > 0) {
      updateFields.updated_at = nowIso();
      await db.collection('users').updateOne({ id: request.authUser!.id }, { $set: updateFields });
    }

    const updated = (await db.collection('users').findOne({ id: request.authUser!.id })) as Record<string, unknown>;
    return ok(reply, {
      user: serializeUserRow(updated as Parameters<typeof serializeUserRow>[0]),
    });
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
      await objectStorage.putObject(`avatars/${fileId}`, data);

      const avatarUrl = `/api/v1/avatars/${fileId}`;
      const db = getDb();
      await db.collection('users').updateOne(
        { id: request.authUser!.id },
        { $set: { avatar_url: avatarUrl, updated_at: nowIso() } }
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
    const rows = (await db
      .collection('auth_sessions')
      .find({ user_id: request.authUser!.id })
      .sort({ created_at: -1 })
      .limit(20)
      .toArray()) as Array<{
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
    const r = await db.collection('auth_sessions').updateOne(
      { id: sessionId, user_id: request.authUser!.id },
      { $set: { revoked_at: nowIso() } }
    );
    if (r.matchedCount === 0) throw Errors.notFound('Session not found');
    return ok(reply, { revoked: true });
  });

  app.post('/api/v1/auth/mfa/setup', { preHandler: requireAuth }, async (request, reply) => {
    const secret = generateTotpSecret();
    const db = getDb();
    await db.collection('users').updateOne(
      { id: request.authUser!.id },
      { $set: { mfa_secret_enc: encryptSecret(secret), updated_at: nowIso() } }
    );
    const otpauthUrl = `otpauth://totp/BugSnap:${encodeURIComponent(request.authUser!.email)}?secret=${secret}&issuer=BugSnap`;
    return ok(reply, { secret, otpauthUrl });
  });

  app.post('/api/v1/auth/mfa/enable', { preHandler: requireAuth }, async (request, reply) => {
    const { code } = mfaVerifySchema.parse(request.body);
    const db = getDb();
    const row = (await db.collection('users').findOne({ id: request.authUser!.id })) as {
      mfa_secret_enc: string | null;
    } | null;
    if (!row?.mfa_secret_enc) throw Errors.validation('Run MFA setup first before enabling');
    if (!verifyTotpCode(decryptSecret(row.mfa_secret_enc), code)) {
      throw new AppError(ERROR_CODES.MFA_INVALID, 'Invalid 6-digit verification code', 400);
    }
    await db.collection('users').updateOne(
      { id: request.authUser!.id },
      { $set: { mfa_enabled: 1, updated_at: nowIso() } }
    );
    await writeAuditLog(db, {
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
    const row = (await db.collection('users').findOne({ id: request.authUser!.id })) as {
      mfa_secret_enc: string | null;
      mfa_enabled: number;
    } | null;
    if (!row?.mfa_enabled || !row.mfa_secret_enc) return ok(reply, { mfaEnabled: false });
    if (!verifyTotpCode(decryptSecret(row.mfa_secret_enc), code)) {
      throw new AppError(ERROR_CODES.MFA_INVALID, 'Invalid 6-digit verification code', 400);
    }
    await db.collection('users').updateOne(
      { id: request.authUser!.id },
      { $set: { mfa_enabled: 0, mfa_secret_enc: null, updated_at: nowIso() } }
    );
    return ok(reply, { mfaEnabled: false });
  });

  app.post('/api/v1/auth/verify-email', { preHandler: [requireAuth, authLimiter] }, async (request, reply) => {
    const { code } = verifyEmailSchema.parse(request.body);
    const db = getDb();
    const list = (await db
      .collection('email_verifications')
      .find({ user_id: request.authUser!.id, code_hash: hashOpaqueToken(code) })
      .sort({ created_at: -1 })
      .limit(1)
      .toArray()) as Array<{ id: string; expires_at: string; used_at: string | null }>;
    const record = list[0];

    if (!record || record.used_at || record.expires_at < nowIso()) {
      throw Errors.validation('Verification code is invalid or expired');
    }

    const ts = nowIso();
    await db.collection('users').updateOne({ id: request.authUser!.id }, { $set: { email_verified: 1, updated_at: ts } });
    await db.collection('email_verifications').updateOne({ id: record.id }, { $set: { used_at: ts } });
    await writeAuditLog(db, {
      actorId: request.authUser!.id,
      action: 'auth.email_verified',
      resourceType: 'user',
      resourceId: request.authUser!.id,
      ipAddress: request.ip,
    });

    return ok(reply, { emailVerified: true });
  });

  app.post('/api/v1/auth/verify-email/resend', { preHandler: [requireAuth, authLimiter] }, async (request, reply) => {
    const db = getDb();
    const userRow = (await db.collection('users').findOne({ id: request.authUser!.id })) as {
      id: string;
      email: string;
      name: string;
      email_verified: number;
    } | null;
    if (!userRow) throw Errors.notFound('User not found');
    if (userRow.email_verified) {
      return ok(reply, { emailVerified: true, alreadyVerified: true });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    await db.collection('email_verifications').insertOne({
      id: newId('evf'),
      user_id: userRow.id,
      code_hash: hashOpaqueToken(code),
      expires_at: expiresAt,
      used_at: null,
      created_at: nowIso(),
    });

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
    const user = (await db.collection('users').findOne({ email })) as {
      id: string;
      email: string;
      name: string;
      google_sub?: string | null;
    } | null;

    let devResetToken: string | undefined;
    if (user && !user.google_sub) {
      const token = generateOpaqueToken(32);
      await db.collection('password_resets').insertOne({
        id: newId('pwr'),
        user_id: user.id,
        token_hash: hashOpaqueToken(token),
        expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
        used_at: null,
        created_at: nowIso(),
      });

      const resetUrl = `${config.siteUrl}/reset-password?token=${encodeURIComponent(token)}`;
      void sendPasswordResetEmail({ to: user.email, name: user.name, resetUrl });
      await writeAuditLog(db, {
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
    const reset = (await db.collection('password_resets').findOne({
      token_hash: hashOpaqueToken(token),
    })) as { id: string; user_id: string; expires_at: string; used_at: string | null } | null;

    if (!reset || reset.used_at || reset.expires_at < nowIso()) {
      throw Errors.validation('Reset token is invalid or expired');
    }
    const newHash = await hashPassword(newPassword);
    const ts = nowIso();
    await db.collection('users').updateOne({ id: reset.user_id }, { $set: { password_hash: newHash, updated_at: ts } });
    await db.collection('password_resets').updateOne({ id: reset.id }, { $set: { used_at: ts } });
    await db.collection('auth_sessions').updateMany(
      { user_id: reset.user_id, revoked_at: null },
      { $set: { revoked_at: ts } }
    );
    return ok(reply, { updated: true });
  });
}
