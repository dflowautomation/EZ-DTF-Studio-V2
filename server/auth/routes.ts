import express, { type NextFunction, type Request, type Response } from 'express';
import {
  isProtectedAdminEmail,
  isValidEmail,
  normalizeEmail,
  type AuthConfig,
} from './config.ts';
import { GoogleTokenError, verifyGoogleIdToken } from './google.ts';
import {
  clearSessionCookie,
  createAuthRateLimiter,
  createCsrfOriginCheck,
  createRequireActiveUser,
  generateSessionToken,
  hashSessionToken,
  readSessionToken,
  requireAdmin,
  setSessionCookie,
  type AuthenticatedRequest,
} from './middleware.ts';
import { hashPassword, validatePassword, verifyPassword } from './password.ts';
import {
  computeEffectiveStatus,
  normalizeExpiryInput,
  toAdminUserView,
  toPublicUser,
  type AuthStore,
  type UserStatus,
} from './store.ts';

function asyncRoute(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req as AuthenticatedRequest, res, next).catch(next);
  };
}

function setNoStore(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Pragma', 'no-cache');
  next();
}

async function issueUserSession(
  req: Request,
  res: Response,
  store: AuthStore,
  config: AuthConfig,
  userId: string
): Promise<void> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + config.sessionTtlMs).toISOString();
  const userAgent = req.get('user-agent')?.slice(0, 240) || null;
  const ipAddress = req.ip || req.socket.remoteAddress || null;

  await store.createSession({
    userId,
    tokenHash,
    userAgent,
    ipAddress,
    expiresAt,
  });
  setSessionCookie(req, res, token, config);
}

export function createAuthRouters(store: AuthStore, config: AuthConfig) {
  const requireActiveUser = createRequireActiveUser(store, config);
  const csrfOriginCheck = createCsrfOriginCheck(config);
  const authRateLimiter = createAuthRateLimiter();

  const authRouter = express.Router();
  authRouter.use(setNoStore);

  authRouter.get('/config', (_req: Request, res: Response) => {
    res.json({
      googleClientId: config.googleClientId,
      googleEnabled: Boolean(config.googleClientId),
    });
  });

  authRouter.get(
    '/me',
    requireActiveUser,
    asyncRoute(async (req, res) => {
      res.json({
        authenticated: true,
        user: toPublicUser(req.authUser!),
      });
    })
  );

  authRouter.post(
    '/login',
    csrfOriginCheck,
    authRateLimiter,
    asyncRoute(async (req, res) => {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!isValidEmail(rawEmail) || !password || password.length > 128) {
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid email or password.',
        });
        return;
      }

      const user = await store.getUserByEmail(rawEmail);
      const validPassword = await verifyPassword(password, user?.passwordHash ?? null);
      if (!user || !validPassword) {
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid email or password.',
        });
        return;
      }

      const effStatus = computeEffectiveStatus(user);
      if (effStatus !== 'active') {
        res.status(403).json({
          code: effStatus === 'expired' ? 'SUBSCRIPTION_EXPIRED' : 'SUBSCRIPTION_INACTIVE',
          error:
            effStatus === 'expired'
              ? 'Your subscription has expired. Contact an administrator to renew access.'
              : 'Your subscription is inactive. Contact an administrator to restore access.',
        });
        return;
      }

      await store.recordLogin(user.id);
      const freshUser = (await store.getUserById(user.id)) ?? user;
      await issueUserSession(req, res, store, config, freshUser.id);
      res.json({
        authenticated: true,
        user: toPublicUser(freshUser),
      });
    })
  );

  authRouter.post(
    '/google',
    csrfOriginCheck,
    authRateLimiter,
    asyncRoute(async (req, res) => {
      if (!config.googleClientId) {
        res.status(503).json({
          code: 'GOOGLE_NOT_CONFIGURED',
          error: 'Google Sign-In is not configured on the server yet. Set GOOGLE_CLIENT_ID in .env.',
        });
        return;
      }

      const credential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
      if (!credential) {
        res.status(400).json({
          code: 'INVALID_GOOGLE_TOKEN',
          error: 'Missing Google sign-in credential.',
        });
        return;
      }

      let verified;
      try {
        verified = await verifyGoogleIdToken(credential, config.googleClientId);
      } catch (err) {
        if (err instanceof GoogleTokenError) {
          res.status(err.status).json({
            code: err.code,
            error: err.message,
          });
          return;
        }
        throw err;
      }

      const normEmail = normalizeEmail(verified.email);
      if (isProtectedAdminEmail(normEmail, config)) {
        const existingAdmin = await store.getUserByEmail(normEmail);
        if (existingAdmin?.googleSub && existingAdmin.googleSub !== verified.sub) {
          res.status(403).json({
            code: 'ACCOUNT_MISMATCH',
            error: 'This email is bound to a different Google identity.',
          });
          return;
        }
        const adminUser = await store.upsertAdminFromGoogle({
          email: verified.email,
          googleSub: verified.sub,
          displayName: verified.displayName,
          avatarUrl: verified.avatarUrl,
        });
        await issueUserSession(req, res, store, config, adminUser.id);
        res.json({
          authenticated: true,
          user: toPublicUser(adminUser),
        });
        return;
      }

      // Strictly NO public signup for non-admin Google accounts
      const existing = await store.getUserByEmail(normEmail);
      if (!existing) {
        res.status(403).json({
          code: 'ACCOUNT_NOT_SUBSCRIBED',
          error: 'This Google account is not an active subscriber. Public sign-up is disabled.',
        });
        return;
      }

      if (existing.googleSub && existing.googleSub !== verified.sub) {
        res.status(403).json({
          code: 'ACCOUNT_MISMATCH',
          error: 'This email is already linked to a different Google account.',
        });
        return;
      }

      const effStatus = computeEffectiveStatus(existing);
      if (effStatus !== 'active') {
        res.status(403).json({
          code: effStatus === 'expired' ? 'SUBSCRIPTION_EXPIRED' : 'SUBSCRIPTION_INACTIVE',
          error:
            effStatus === 'expired'
              ? 'Your subscription has expired. Contact an administrator to renew access.'
              : 'Your subscription is inactive. Contact an administrator to restore access.',
        });
        return;
      }

      const boundUser = await store.bindGoogleLogin({
        userId: existing.id,
        googleSub: verified.sub,
        displayName: verified.displayName,
        avatarUrl: verified.avatarUrl,
      });
      await issueUserSession(req, res, store, config, boundUser.id);
      res.json({
        authenticated: true,
        user: toPublicUser(boundUser),
      });
    })
  );

  authRouter.post(
    '/logout',
    csrfOriginCheck,
    asyncRoute(async (req, res) => {
      const token = readSessionToken(req);
      if (token) {
        await store.revokeSessionByTokenHash(hashSessionToken(token), 'logout');
      }
      clearSessionCookie(req, res, config);
      res.json({ ok: true });
    })
  );

  const adminRouter = express.Router();
  adminRouter.use(setNoStore);
  adminRouter.use(requireActiveUser, requireAdmin);
  adminRouter.use(csrfOriginCheck);

  adminRouter.get(
    '/subscribers',
    asyncRoute(async (req, res) => {
      const q = typeof req.query?.q === 'string' ? req.query.q : '';
      const rawStatus = typeof req.query?.status === 'string' ? req.query.status : 'all';
      const status: UserStatus | 'all' =
        rawStatus === 'active' || rawStatus === 'inactive' || rawStatus === 'expired'
          ? rawStatus
          : 'all';
      const users = await store.listUsers(config, { q, status });
      res.json({ users });
    })
  );

  adminRouter.post(
    '/subscribers',
    asyncRoute(async (req, res) => {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
      if (!isValidEmail(rawEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      if (isProtectedAdminEmail(rawEmail, config)) {
        res.status(400).json({
          code: 'CANNOT_MODIFY_PROTECTED_ADMIN',
          error: 'Protected admin emails auto-provision via Google Sign-In and cannot be added as subscribers.',
        });
        return;
      }

      const existing = await store.getUserByEmail(rawEmail);
      if (existing) {
        res.status(409).json({
          code: 'EMAIL_EXISTS',
          error: 'A user with this email already exists.',
        });
        return;
      }

      let passwordHash: string | null = null;
      const rawPassword = req.body?.password;
      if (rawPassword !== undefined && rawPassword !== null && rawPassword !== '') {
        const pwErr = validatePassword(rawPassword);
        if (pwErr) {
          res.status(400).json({ error: pwErr });
          return;
        }
        passwordHash = await hashPassword(rawPassword as string);
      }

      const rawStatus = req.body?.status;
      const status: UserStatus =
        rawStatus === 'inactive' || rawStatus === 'expired' || rawStatus === 'active'
          ? rawStatus
          : 'active';

      const expiryParsed = normalizeExpiryInput(req.body?.subscriptionExpiresAt);
      if (!expiryParsed.ok) {
        res.status(400).json({ error: expiryParsed.error });
        return;
      }

      const displayName =
        typeof req.body?.displayName === 'string' && req.body.displayName.trim()
          ? req.body.displayName.trim().slice(0, 80)
          : null;

      const created = await store.createSubscriber({
        email: rawEmail.trim(),
        displayName,
        passwordHash,
        status,
        subscriptionExpiresAt: expiryParsed.value,
      });

      res.status(201).json({
        user: toAdminUserView(created, 0, config),
      });
    })
  );

  adminRouter.patch(
    '/subscribers/:id',
    asyncRoute(async (req, res) => {
      const id = String(req.params.id || '');
      const target = await store.getUserById(id);
      if (!target) {
        res.status(404).json({ error: 'Subscriber not found.' });
        return;
      }

      if (
        isProtectedAdminEmail(target.email, config) ||
        target.role === 'admin' ||
        target.id === req.authUser?.id
      ) {
        res.status(400).json({
          code: 'CANNOT_MODIFY_PROTECTED_ADMIN',
          error: 'Protected admin accounts cannot be deactivated or altered here.',
        });
        return;
      }

      let nextStatus: UserStatus | undefined;
      if (req.body?.status !== undefined) {
        if (
          req.body.status !== 'active' &&
          req.body.status !== 'inactive' &&
          req.body.status !== 'expired'
        ) {
          res.status(400).json({ error: 'Status must be active, inactive, or expired.' });
          return;
        }
        nextStatus = req.body.status;
      }

      let nextExpiresAt: string | null | undefined;
      if (req.body?.subscriptionExpiresAt !== undefined) {
        const parsed = normalizeExpiryInput(req.body.subscriptionExpiresAt);
        if (!parsed.ok) {
          res.status(400).json({ error: parsed.error });
          return;
        }
        nextExpiresAt = parsed.value;
      }

      let nextPasswordHash: string | null | undefined;
      if (req.body?.password !== undefined && req.body.password !== '') {
        const pwErr = validatePassword(req.body.password);
        if (pwErr) {
          res.status(400).json({ error: pwErr });
          return;
        }
        nextPasswordHash = await hashPassword(req.body.password as string);
      } else if (req.body?.clearPassword === true) {
        nextPasswordHash = null;
      }

      const nextDisplayName =
        req.body?.displayName !== undefined
          ? typeof req.body.displayName === 'string' && req.body.displayName.trim()
            ? req.body.displayName.trim().slice(0, 80)
            : null
          : undefined;

      const updated = await store.updateSubscriber(id, {
        displayName: nextDisplayName,
        status: nextStatus,
        subscriptionExpiresAt: nextExpiresAt,
        passwordHash: nextPasswordHash,
      });

      if (!updated) {
        res.status(404).json({ error: 'Subscriber not found.' });
        return;
      }

      const nextEff = computeEffectiveStatus(updated);
      if (nextEff !== 'active' || nextPasswordHash !== undefined) {
        await store.revokeAllUserSessions(
          id,
          nextEff !== 'active' ? 'subscription_inactive' : 'password_change'
        );
      }

      const allViews = await store.listUsers(config);
      const view = allViews.find((u) => u.id === id) ?? toAdminUserView(updated, 0, config);
      res.json({ user: view });
    })
  );

  adminRouter.delete(
    '/subscribers/:id',
    asyncRoute(async (req, res) => {
      const id = String(req.params.id || '');
      const target = await store.getUserById(id);
      if (!target) {
        res.status(404).json({ error: 'Subscriber not found.' });
        return;
      }

      if (
        isProtectedAdminEmail(target.email, config) ||
        target.role === 'admin' ||
        target.id === req.authUser?.id
      ) {
        res.status(400).json({
          code: 'CANNOT_DELETE_PROTECTED_ADMIN',
          error: 'Protected admin accounts cannot be deleted.',
        });
        return;
      }

      await store.deleteSubscriber(id);
      res.json({ ok: true });
    })
  );

  adminRouter.post(
    '/subscribers/:id/revoke-sessions',
    asyncRoute(async (req, res) => {
      const id = String(req.params.id || '');
      const target = await store.getUserById(id);
      if (!target) {
        res.status(404).json({ error: 'Subscriber not found.' });
        return;
      }
      if (target.id === req.authUser?.id) {
        res.status(400).json({
          code: 'CANNOT_MODIFY_PROTECTED_ADMIN',
          error: 'Use Sign Out to end your own current session.',
        });
        return;
      }
      const revokedCount = await store.revokeAllUserSessions(id, 'admin');
      res.json({ ok: true, revokedCount });
    })
  );

  return {
    authRouter,
    adminRouter,
    requireActiveUser,
    requireAdmin,
    csrfOriginCheck,
  };
}
