import { handleAiRequest } from './ai.ts';
import {
  D1AuthStore,
  computeEffectiveStatus,
  normalizeExpiryInput,
  toAdminUserView,
  toPublicUser,
  type SessionRecord,
  type UserRecord,
  type UserStatus,
} from './d1Store.ts';
import { GoogleTokenError, verifyGoogleIdToken } from './google.ts';
import { hashPassword, validatePassword, verifyPassword } from './password.ts';
import {
  COOKIE_NAME,
  getWorkerAuthConfig,
  isProtectedAdminEmail,
  isValidEmail,
  normalizeEmail,
  type ExecutionContext,
  type ScheduledEvent,
  type WorkerAuthConfig,
  type WorkerEnv,
} from './types.ts';

const MAX_AUTH_JSON_BYTES = 100 * 1024;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_PER_IP = 30;
const RATE_MAX_PER_IP_EMAIL = 10;

const ipBuckets = new Map<string, number[]>();
const ipEmailBuckets = new Map<string, number[]>();

function addSecurityHeaders(headers: Headers, noStore: boolean): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (noStore) {
    headers.set('Cache-Control', 'private, no-store');
    headers.set('Pragma', 'no-cache');
  }
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: HeadersInit,
  noStore = false
): Response {
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  addSecurityHeaders(headers, noStore);
  return new Response(JSON.stringify(data), { status, headers });
}

function authJson(data: unknown, status = 200, cookieHeader?: string): Response {
  const headers = new Headers();
  if (cookieHeader) {
    headers.set('Set-Cookie', cookieHeader);
  }
  return jsonResponse(data, status, headers, true);
}

function generateSessionToken(): string {
  const bytes = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hashSessionToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const out = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < out.length; i++) {
    hex += out[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function parseCookieHeader(headerValue: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headerValue) return out;
  for (const part of headerValue.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function readSessionToken(request: Request): string | null {
  const cookies = parseCookieHeader(request.headers.get('cookie'));
  const val = cookies[COOKIE_NAME];
  return typeof val === 'string' && val.length >= 16 ? val : null;
}

function shouldUseSecureCookie(request: Request, config: WorkerAuthConfig): boolean {
  if (config.cookieSecureOverride !== null) {
    return config.cookieSecureOverride;
  }
  const url = new URL(request.url);
  if (url.protocol === 'https:') return true;
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (proto === 'https') return true;
  for (const origin of config.allowedOrigins) {
    if (origin.startsWith('https://')) return true;
  }
  return false;
}

function buildSetSessionCookie(
  request: Request,
  token: string,
  config: WorkerAuthConfig
): string {
  const maxAgeSec = Math.max(60, Math.floor(config.sessionTtlMs / 1000));
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (shouldUseSecureCookie(request, config)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function buildClearSessionCookie(request: Request, config: WorkerAuthConfig): string {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (shouldUseSecureCookie(request, config)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function checkCsrfOrigin(request: Request, config: WorkerAuthConfig): Response | null {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return null;
  }

  const originHeader = request.headers.get('origin');
  const refererHeader = request.headers.get('referer');
  let sourceOrigin: string | null = null;

  if (originHeader) {
    sourceOrigin = originHeader.replace(/\/+$/, '');
  } else if (refererHeader) {
    try {
      sourceOrigin = new URL(refererHeader).origin;
    } catch {
      sourceOrigin = null;
    }
  }

  if (!sourceOrigin) {
    return authJson(
      {
        code: 'CSRF_ORIGIN_MISMATCH',
        error: 'Request origin header is required for this action.',
      },
      403
    );
  }

  const requestOrigin = new URL(request.url).origin;
  if (config.allowedOrigins.has(sourceOrigin) || sourceOrigin === requestOrigin) {
    return null;
  }

  return authJson(
    {
      code: 'CSRF_ORIGIN_MISMATCH',
      error: 'Cross-origin mutation rejected.',
    },
    403
  );
}

function checkBucket(
  map: Map<string, number[]>,
  key: string,
  limit: number,
  now: number
): boolean {
  const prev = map.get(key) ?? [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= limit) {
    map.set(key, recent);
    return false;
  }
  recent.push(now);
  map.set(key, recent);
  if (map.size > 2000) {
    for (const [k, list] of map.entries()) {
      if (list.every((ts) => now - ts >= RATE_WINDOW_MS)) {
        map.delete(k);
      }
    }
  }
  return true;
}

function getClientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function checkAuthRateLimit(request: Request, rawEmail = ''): Response | null {
  const now = Date.now();
  const ip = getClientIp(request);
  if (!checkBucket(ipBuckets, ip, RATE_MAX_PER_IP, now)) {
    return authJson(
      {
        code: 'RATE_LIMITED',
        error: 'Too many sign-in attempts. Please wait a few minutes and try again.',
      },
      429
    );
  }
  if (rawEmail) {
    const key = `${ip}:${normalizeEmail(rawEmail)}`;
    if (!checkBucket(ipEmailBuckets, key, RATE_MAX_PER_IP_EMAIL, now)) {
      return authJson(
        {
          code: 'RATE_LIMITED',
          error: 'Too many sign-in attempts for this account. Please wait a few minutes.',
        },
        429
      );
    }
  }
  return null;
}

async function readJsonBody(
  request: Request,
  maxBytes: number
): Promise<Record<string, unknown> | null> {
  const rawContentLen = request.headers.get('content-length');
  if (rawContentLen && Number(rawContentLen) > maxBytes) {
    return null;
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return null;
  }
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function issueUserSession(
  request: Request,
  store: D1AuthStore,
  config: WorkerAuthConfig,
  userId: string
): Promise<string> {
  const token = generateSessionToken();
  const tokenHash = await hashSessionToken(token);
  const expiresAt = new Date(Date.now() + config.sessionTtlMs).toISOString();
  const userAgent = request.headers.get('user-agent')?.slice(0, 240) || null;
  const ipAddress = getClientIp(request);

  await store.createSession({
    userId,
    tokenHash,
    userAgent,
    ipAddress,
    expiresAt,
  });

  return buildSetSessionCookie(request, token, config);
}

async function authenticateRequest(
  request: Request,
  store: D1AuthStore,
  config: WorkerAuthConfig,
  ctx: ExecutionContext
): Promise<{ user: UserRecord; session: SessionRecord } | { errorResponse: Response }> {
  const token = readSessionToken(request);
  if (!token) {
    return {
      errorResponse: authJson(
        {
          authenticated: false,
          code: 'UNAUTHENTICATED',
          error: 'Please sign in to access EZ DTF Studio.',
        },
        401
      ),
    };
  }

  const tokenHash = await hashSessionToken(token);
  const found = await store.getSessionWithUserByTokenHash(tokenHash);
  if (!found) {
    return {
      errorResponse: authJson(
        {
          authenticated: false,
          code: 'UNAUTHENTICATED',
          error: 'Your session is no longer valid. Please sign in again.',
        },
        401,
        buildClearSessionCookie(request, config)
      ),
    };
  }

  const { session, user } = found;
  const nowMs = Date.now();

  if (session.revokedAt) {
    return {
      errorResponse: authJson(
        {
          authenticated: false,
          code: 'SESSION_REVOKED',
          error: 'Your session was signed out. Please sign in again.',
        },
        401,
        buildClearSessionCookie(request, config)
      ),
    };
  }

  const sessionExpMs = Date.parse(session.expiresAt);
  if (!Number.isFinite(sessionExpMs) || sessionExpMs <= nowMs) {
    await store.revokeSessionById(session.id, 'expired');
    return {
      errorResponse: authJson(
        {
          authenticated: false,
          code: 'UNAUTHENTICATED',
          error: 'Your session has expired. Please sign in again.',
        },
        401,
        buildClearSessionCookie(request, config)
      ),
    };
  }

  const effectiveStatus = computeEffectiveStatus(user, nowMs);
  if (effectiveStatus !== 'active') {
    await store.revokeSessionById(
      session.id,
      effectiveStatus === 'expired' ? 'subscription_expired' : 'subscription_inactive'
    );
    return {
      errorResponse: authJson(
        {
          authenticated: false,
          code: effectiveStatus === 'expired' ? 'SUBSCRIPTION_EXPIRED' : 'SUBSCRIPTION_INACTIVE',
          error:
            effectiveStatus === 'expired'
              ? 'Your subscription has expired. Please renew to continue.'
              : 'Your subscription is inactive. Contact an administrator.',
        },
        401,
        buildClearSessionCookie(request, config)
      ),
    };
  }

  const lastSeenMs = Date.parse(session.lastSeenAt);
  if (!Number.isFinite(lastSeenMs) || nowMs - lastSeenMs > 60 * 60 * 1000) {
    const nextExp = new Date(nowMs + config.sessionTtlMs).toISOString();
    ctx.waitUntil(store.touchSession(session.id, nextExp));
  }

  return { user, session };
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = request.method.toUpperCase();

    if (!pathname.startsWith('/api')) {
      return new Response('Not found', { status: 404 });
    }

    const config = getWorkerAuthConfig(env, url.origin);
    const store = new D1AuthStore(env.DB);

    try {
      // ---- AUTH ROUTES ----
      if (pathname === '/api/auth/config' && method === 'GET') {
        return authJson({
          googleClientId: config.googleClientId,
          googleEnabled: Boolean(config.googleClientId),
        });
      }

      if (pathname === '/api/auth/me' && method === 'GET') {
        const auth = await authenticateRequest(request, store, config, ctx);
        if ('errorResponse' in auth) return auth.errorResponse;
        return authJson({
          authenticated: true,
          user: toPublicUser(auth.user),
        });
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const csrfErr = checkCsrfOrigin(request, config);
        if (csrfErr) return csrfErr;

        const body = await readJsonBody(request, MAX_AUTH_JSON_BYTES);
        if (!body) {
          return authJson({ error: 'Malformed or oversized JSON request body.' }, 400);
        }

        const rawEmail = typeof body.email === 'string' ? body.email : '';
        const rateErr = checkAuthRateLimit(request, rawEmail);
        if (rateErr) return rateErr;

        const password = typeof body.password === 'string' ? body.password : '';
        if (!isValidEmail(rawEmail) || !password || password.length > 128) {
          return authJson(
            {
              code: 'INVALID_CREDENTIALS',
              error: 'Invalid email or password.',
            },
            401
          );
        }

        const user = await store.getUserByEmail(rawEmail);
        const validPassword = await verifyPassword(password, user?.passwordHash ?? null);
        if (!user || !validPassword) {
          return authJson(
            {
              code: 'INVALID_CREDENTIALS',
              error: 'Invalid email or password.',
            },
            401
          );
        }

        const effStatus = computeEffectiveStatus(user);
        if (effStatus !== 'active') {
          return authJson(
            {
              code: effStatus === 'expired' ? 'SUBSCRIPTION_EXPIRED' : 'SUBSCRIPTION_INACTIVE',
              error:
                effStatus === 'expired'
                  ? 'Your subscription has expired. Contact an administrator to renew access.'
                  : 'Your subscription is inactive. Contact an administrator to restore access.',
            },
            403
          );
        }

        await store.recordLogin(user.id);
        const freshUser = (await store.getUserById(user.id)) ?? user;
        const cookieHeader = await issueUserSession(request, store, config, freshUser.id);
        return authJson(
          {
            authenticated: true,
            user: toPublicUser(freshUser),
          },
          200,
          cookieHeader
        );
      }

      if (pathname === '/api/auth/google' && method === 'POST') {
        const csrfErr = checkCsrfOrigin(request, config);
        if (csrfErr) return csrfErr;

        const rateErr = checkAuthRateLimit(request);
        if (rateErr) return rateErr;

        if (!config.googleClientId) {
          return authJson(
            {
              code: 'GOOGLE_NOT_CONFIGURED',
              error:
                'Google Sign-In is not configured on the server yet. Set GOOGLE_CLIENT_ID in Worker secrets.',
            },
            503
          );
        }

        const body = await readJsonBody(request, MAX_AUTH_JSON_BYTES);
        if (!body) {
          return authJson({ error: 'Malformed or oversized JSON request body.' }, 400);
        }

        const credential = typeof body.credential === 'string' ? body.credential.trim() : '';
        if (!credential) {
          return authJson(
            {
              code: 'INVALID_GOOGLE_TOKEN',
              error: 'Missing Google sign-in credential.',
            },
            400
          );
        }

        let verified;
        try {
          verified = await verifyGoogleIdToken(credential, config.googleClientId);
        } catch (err) {
          if (err instanceof GoogleTokenError) {
            return authJson({ code: err.code, error: err.message }, err.status);
          }
          throw err;
        }

        const normEmail = normalizeEmail(verified.email);
        if (isProtectedAdminEmail(normEmail, config)) {
          const existingAdmin = await store.getUserByEmail(normEmail);
          if (existingAdmin?.googleSub && existingAdmin.googleSub !== verified.sub) {
            return authJson(
              {
                code: 'ACCOUNT_MISMATCH',
                error: 'This email is bound to a different Google identity.',
              },
              403
            );
          }
          const adminUser = await store.upsertAdminFromGoogle({
            email: verified.email,
            googleSub: verified.sub,
            displayName: verified.displayName,
            avatarUrl: verified.avatarUrl,
          });
          const cookieHeader = await issueUserSession(request, store, config, adminUser.id);
          return authJson(
            {
              authenticated: true,
              user: toPublicUser(adminUser),
            },
            200,
            cookieHeader
          );
        }

        // Strictly NO public signup for non-admin Google accounts
        const existing = await store.getUserByEmail(normEmail);
        if (!existing) {
          return authJson(
            {
              code: 'ACCOUNT_NOT_SUBSCRIBED',
              error:
                'This Google account is not an active subscriber. Public sign-up is disabled.',
            },
            403
          );
        }

        if (existing.googleSub && existing.googleSub !== verified.sub) {
          return authJson(
            {
              code: 'ACCOUNT_MISMATCH',
              error: 'This email is already linked to a different Google account.',
            },
            403
          );
        }

        const effStatus = computeEffectiveStatus(existing);
        if (effStatus !== 'active') {
          return authJson(
            {
              code: effStatus === 'expired' ? 'SUBSCRIPTION_EXPIRED' : 'SUBSCRIPTION_INACTIVE',
              error:
                effStatus === 'expired'
                  ? 'Your subscription has expired. Contact an administrator to renew access.'
                  : 'Your subscription is inactive. Contact an administrator to restore access.',
            },
            403
          );
        }

        const boundUser = await store.bindGoogleLogin({
          userId: existing.id,
          googleSub: verified.sub,
          displayName: verified.displayName,
          avatarUrl: verified.avatarUrl,
        });
        const cookieHeader = await issueUserSession(request, store, config, boundUser.id);
        return authJson(
          {
            authenticated: true,
            user: toPublicUser(boundUser),
          },
          200,
          cookieHeader
        );
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        const csrfErr = checkCsrfOrigin(request, config);
        if (csrfErr) return csrfErr;

        const token = readSessionToken(request);
        if (token) {
          await store.revokeSessionByTokenHash(await hashSessionToken(token), 'logout');
        }
        return authJson({ ok: true }, 200, buildClearSessionCookie(request, config));
      }

      // ---- ADMIN ROUTES ----
      if (pathname.startsWith('/api/admin')) {
        const auth = await authenticateRequest(request, store, config, ctx);
        if ('errorResponse' in auth) return auth.errorResponse;

        if (auth.user.role !== 'admin') {
          return authJson(
            {
              code: 'FORBIDDEN',
              error: 'Administrator access is required.',
            },
            403
          );
        }

        const csrfErr = checkCsrfOrigin(request, config);
        if (csrfErr) return csrfErr;

        if (pathname === '/api/admin/subscribers' && method === 'GET') {
          const q = url.searchParams.get('q') ?? '';
          const rawStatus = url.searchParams.get('status') ?? 'all';
          const status: UserStatus | 'all' =
            rawStatus === 'active' || rawStatus === 'inactive' || rawStatus === 'expired'
              ? rawStatus
              : 'all';
          const users = await store.listUsers(config, { q, status });
          return authJson({ users });
        }

        if (pathname === '/api/admin/subscribers' && method === 'POST') {
          const body = await readJsonBody(request, MAX_AUTH_JSON_BYTES);
          if (!body) {
            return authJson({ error: 'Malformed or oversized JSON request body.' }, 400);
          }

          const rawEmail = typeof body.email === 'string' ? body.email : '';
          if (!isValidEmail(rawEmail)) {
            return authJson({ error: 'Please enter a valid email address.' }, 400);
          }

          if (isProtectedAdminEmail(rawEmail, config)) {
            return authJson(
              {
                code: 'CANNOT_MODIFY_PROTECTED_ADMIN',
                error:
                  'Protected admin emails auto-provision via Google Sign-In and cannot be added as subscribers.',
              },
              400
            );
          }

          const existing = await store.getUserByEmail(rawEmail);
          if (existing) {
            return authJson(
              {
                code: 'EMAIL_EXISTS',
                error: 'A user with this email already exists.',
              },
              409
            );
          }

          let passwordHash: string | null = null;
          const rawPassword = body.password;
          if (rawPassword !== undefined && rawPassword !== null && rawPassword !== '') {
            const pwErr = validatePassword(rawPassword);
            if (pwErr) {
              return authJson({ error: pwErr }, 400);
            }
            passwordHash = await hashPassword(rawPassword as string);
          }

          const rawStatus = body.status;
          const status: UserStatus =
            rawStatus === 'inactive' || rawStatus === 'expired' || rawStatus === 'active'
              ? rawStatus
              : 'active';

          const expiryParsed = normalizeExpiryInput(body.subscriptionExpiresAt);
          if (!expiryParsed.ok) {
            return authJson({ error: expiryParsed.error }, 400);
          }

          const displayName =
            typeof body.displayName === 'string' && body.displayName.trim()
              ? body.displayName.trim().slice(0, 80)
              : null;

          const created = await store.createSubscriber({
            email: rawEmail.trim(),
            displayName,
            passwordHash,
            status,
            subscriptionExpiresAt: expiryParsed.value,
          });

          return authJson({ user: toAdminUserView(created, 0, config) }, 201);
        }

        const revokeMatch = pathname.match(/^\/api\/admin\/subscribers\/([^/]+)\/revoke-sessions$/);
        if (revokeMatch && method === 'POST') {
          const id = decodeURIComponent(revokeMatch[1]);
          const target = await store.getUserById(id);
          if (!target) {
            return authJson({ error: 'Subscriber not found.' }, 404);
          }
          if (target.id === auth.user.id) {
            return authJson(
              {
                code: 'CANNOT_MODIFY_PROTECTED_ADMIN',
                error: 'Use Sign Out to end your own current session.',
              },
              400
            );
          }
          const revokedCount = await store.revokeAllUserSessions(id, 'admin');
          return authJson({ ok: true, revokedCount });
        }

        const subMatch = pathname.match(/^\/api\/admin\/subscribers\/([^/]+)$/);
        if (subMatch && method === 'PATCH') {
          const id = decodeURIComponent(subMatch[1]);
          const target = await store.getUserById(id);
          if (!target) {
            return authJson({ error: 'Subscriber not found.' }, 404);
          }

          if (
            isProtectedAdminEmail(target.email, config) ||
            target.role === 'admin' ||
            target.id === auth.user.id
          ) {
            return authJson(
              {
                code: 'CANNOT_MODIFY_PROTECTED_ADMIN',
                error: 'Protected admin accounts cannot be deactivated or altered here.',
              },
              400
            );
          }

          const body = await readJsonBody(request, MAX_AUTH_JSON_BYTES);
          if (!body) {
            return authJson({ error: 'Malformed or oversized JSON request body.' }, 400);
          }

          let nextStatus: UserStatus | undefined;
          if (body.status !== undefined) {
            if (
              body.status !== 'active' &&
              body.status !== 'inactive' &&
              body.status !== 'expired'
            ) {
              return authJson({ error: 'Status must be active, inactive, or expired.' }, 400);
            }
            nextStatus = body.status;
          }

          let nextExpiresAt: string | null | undefined;
          if (body.subscriptionExpiresAt !== undefined) {
            const parsed = normalizeExpiryInput(body.subscriptionExpiresAt);
            if (!parsed.ok) {
              return authJson({ error: parsed.error }, 400);
            }
            nextExpiresAt = parsed.value;
          }

          let nextPasswordHash: string | null | undefined;
          if (body.password !== undefined && body.password !== '') {
            const pwErr = validatePassword(body.password);
            if (pwErr) {
              return authJson({ error: pwErr }, 400);
            }
            nextPasswordHash = await hashPassword(body.password as string);
          } else if (body.clearPassword === true) {
            nextPasswordHash = null;
          }

          const nextDisplayName =
            body.displayName !== undefined
              ? typeof body.displayName === 'string' && body.displayName.trim()
                ? body.displayName.trim().slice(0, 80)
                : null
              : undefined;

          const updated = await store.updateSubscriber(id, {
            displayName: nextDisplayName,
            status: nextStatus,
            subscriptionExpiresAt: nextExpiresAt,
            passwordHash: nextPasswordHash,
          });

          if (!updated) {
            return authJson({ error: 'Subscriber not found.' }, 404);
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
          return authJson({ user: view });
        }

        if (subMatch && method === 'DELETE') {
          const id = decodeURIComponent(subMatch[1]);
          const target = await store.getUserById(id);
          if (!target) {
            return authJson({ error: 'Subscriber not found.' }, 404);
          }

          if (
            isProtectedAdminEmail(target.email, config) ||
            target.role === 'admin' ||
            target.id === auth.user.id
          ) {
            return authJson(
              {
                code: 'CANNOT_DELETE_PROTECTED_ADMIN',
                error: 'Protected admin accounts cannot be deleted.',
              },
              400
            );
          }

          await store.deleteSubscriber(id);
          return authJson({ ok: true });
        }
      }

      // ---- AI ROUTES ----
      if (pathname.startsWith('/api/ai')) {
        const auth = await authenticateRequest(request, store, config, ctx);
        if ('errorResponse' in auth) return auth.errorResponse;

        if (method !== 'GET') {
          const csrfErr = checkCsrfOrigin(request, config);
          if (csrfErr) return csrfErr;
        }

        const aiResp = await handleAiRequest({
          request,
          pathname,
          env,
          readJsonBody,
          jsonResponse: (data, status) => jsonResponse(data, status),
        });
        if (aiResp) return aiResp;
      }

      return jsonResponse({ error: 'API endpoint not found.' }, 404);
    } catch (err) {
      console.error('[Worker Unhandled Error]', err);
      return jsonResponse({ error: 'Internal server error.' }, 500);
    }
  },

  async scheduled(_event: ScheduledEvent, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    const store = new D1AuthStore(env.DB);
    ctx.waitUntil(
      store.pruneExpiredSessions().catch((err) => {
        console.error('Failed to prune expired sessions:', err);
      })
    );
  },
};
