import { createHash, randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { COOKIE_NAME, normalizeEmail, type AuthConfig } from './config.ts';
import {
  computeEffectiveStatus,
  type AuthStore,
  type SessionRecord,
  type UserRecord,
} from './store.ts';

export interface AuthenticatedRequest extends Request {
  authUser?: UserRecord;
  authSession?: SessionRecord;
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function parseCookieHeader(headerValue: string | undefined): Record<string, string> {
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

export function readSessionToken(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  const val = cookies[COOKIE_NAME];
  return typeof val === 'string' && val.length >= 16 ? val : null;
}

function shouldUseSecureCookie(req: Request, config: AuthConfig): boolean {
  if (config.cookieSecureOverride !== null) {
    return config.cookieSecureOverride;
  }
  if (req.secure) return true;
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (proto === 'https') return true;
  for (const origin of config.allowedOrigins) {
    if (origin.startsWith('https://')) return true;
  }
  return false;
}

export function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
  config: AuthConfig
): void {
  const maxAgeSec = Math.max(60, Math.floor(config.sessionTtlMs / 1000));
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (shouldUseSecureCookie(req, config)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response, config: AuthConfig): void {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (shouldUseSecureCookie(req, config)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createCsrfOriginCheck(config: AuthConfig) {
  return (req: Request, res: Response, next: NextFunction) => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      next();
      return;
    }

    const originHeader = req.get('origin');
    const refererHeader = req.get('referer');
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
      res.status(403).json({
        code: 'CSRF_ORIGIN_MISMATCH',
        error: 'Request origin header is required for this action.',
      });
      return;
    }

    const hostHeader = req.get('host');
    const requestOrigin = hostHeader
      ? `${req.secure || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http'}://${hostHeader}`
      : null;

    if (
      config.allowedOrigins.has(sourceOrigin) ||
      (requestOrigin && sourceOrigin === requestOrigin)
    ) {
      next();
      return;
    }

    res.status(403).json({
      code: 'CSRF_ORIGIN_MISMATCH',
      error: 'Cross-origin mutation rejected.',
    });
  };
}

export function createAuthRateLimiter() {
  const windowMs = 15 * 60 * 1000;
  const maxPerIp = 30;
  const maxPerIpEmail = 10;
  const ipBuckets = new Map<string, number[]>();
  const ipEmailBuckets = new Map<string, number[]>();

  const checkBucket = (
    map: Map<string, number[]>,
    key: string,
    limit: number,
    now: number
  ): boolean => {
    const prev = map.get(key) ?? [];
    const recent = prev.filter((ts) => now - ts < windowMs);
    if (recent.length >= limit) {
      map.set(key, recent);
      return false;
    }
    recent.push(now);
    map.set(key, recent);
    if (map.size > 2000) {
      for (const [k, list] of map.entries()) {
        if (list.every((ts) => now - ts >= windowMs)) {
          map.delete(k);
        }
      }
    }
    return true;
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkBucket(ipBuckets, ip, maxPerIp, now)) {
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Too many sign-in attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    if (rawEmail) {
      const key = `${ip}:${normalizeEmail(rawEmail)}`;
      if (!checkBucket(ipEmailBuckets, key, maxPerIpEmail, now)) {
        res.status(429).json({
          code: 'RATE_LIMITED',
          error: 'Too many sign-in attempts for this account. Please wait a few minutes.',
        });
        return;
      }
    }
    next();
  };
}

export function createRequireActiveUser(store: AuthStore, config: AuthConfig) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const token = readSessionToken(req);
      if (!token) {
        res.status(401).json({
          authenticated: false,
          code: 'UNAUTHENTICATED',
          error: 'Please sign in to access EZ DTF Studio.',
        });
        return;
      }

      const tokenHash = hashSessionToken(token);
      const found = await store.getSessionWithUserByTokenHash(tokenHash);
      if (!found) {
        clearSessionCookie(req, res, config);
        res.status(401).json({
          authenticated: false,
          code: 'UNAUTHENTICATED',
          error: 'Your session is no longer valid. Please sign in again.',
        });
        return;
      }

      const { session, user } = found;
      const nowMs = Date.now();
      if (session.revokedAt) {
        clearSessionCookie(req, res, config);
        res.status(401).json({
          authenticated: false,
          code: 'SESSION_REVOKED',
          error: 'Your session was signed out. Please sign in again.',
        });
        return;
      }

      const sessionExpMs = Date.parse(session.expiresAt);
      if (!Number.isFinite(sessionExpMs) || sessionExpMs <= nowMs) {
        await store.revokeSessionById(session.id, 'expired');
        clearSessionCookie(req, res, config);
        res.status(401).json({
          authenticated: false,
          code: 'UNAUTHENTICATED',
          error: 'Your session has expired. Please sign in again.',
        });
        return;
      }

      const effectiveStatus = computeEffectiveStatus(user, nowMs);
      if (effectiveStatus !== 'active') {
        await store.revokeSessionById(
          session.id,
          effectiveStatus === 'expired' ? 'subscription_expired' : 'subscription_inactive'
        );
        clearSessionCookie(req, res, config);
        res.status(401).json({
          authenticated: false,
          code: effectiveStatus === 'expired' ? 'SUBSCRIPTION_EXPIRED' : 'SUBSCRIPTION_INACTIVE',
          error:
            effectiveStatus === 'expired'
              ? 'Your subscription has expired. Please renew to continue.'
              : 'Your subscription is inactive. Contact an administrator.',
        });
        return;
      }

      // Slide session window if last_seen_at is > 1 hour old
      const lastSeenMs = Date.parse(session.lastSeenAt);
      if (!Number.isFinite(lastSeenMs) || nowMs - lastSeenMs > 60 * 60 * 1000) {
        const nextExp = new Date(nowMs + config.sessionTtlMs).toISOString();
        void store.touchSession(session.id, nextExp);
      }

      req.authUser = user;
      req.authSession = session;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Administrator access is required.',
    });
    return;
  }
  next();
}
