import path from 'node:path';

export const COOKIE_NAME = 'ezdtf_sid';

export const DEFAULT_ADMIN_GOOGLE_EMAILS = [
  'donatello0214@gmail.com',
  'dflowautomation@gmail.com',
] as const;

export interface AuthConfig {
  googleClientId: string | null;
  adminGoogleEmails: Set<string>;
  authDbPath: string;
  sessionTtlDays: number;
  sessionTtlMs: number;
  allowedOrigins: Set<string>;
  trustProxyHops: number;
  cookieSecureOverride: boolean | null;
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(raw: string): boolean {
  const email = normalizeEmail(raw);
  if (email.length < 3 || email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function getAuthConfig(port: number): AuthConfig {
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || null;

  const rawAdminList = process.env.ADMIN_GOOGLE_EMAILS?.trim();
  const parsedAdmins = rawAdminList
    ? rawAdminList
        .split(',')
        .map((e) => normalizeEmail(e))
        .filter(Boolean)
    : [...DEFAULT_ADMIN_GOOGLE_EMAILS];
  // Always retain the two core hardcoded owner admin accounts as protected defaults
  const adminGoogleEmails = new Set<string>([
    ...DEFAULT_ADMIN_GOOGLE_EMAILS,
    ...parsedAdmins,
  ]);

  const rawDbPath = process.env.AUTH_DB_PATH?.trim() || './data/auth.db';
  const authDbPath = path.isAbsolute(rawDbPath)
    ? rawDbPath
    : path.resolve(process.cwd(), rawDbPath);

  const rawTtl = Number(process.env.SESSION_TTL_DAYS?.trim() || '30');
  const sessionTtlDays =
    Number.isFinite(rawTtl) && rawTtl >= 1 && rawTtl <= 365 ? Math.floor(rawTtl) : 30;

  const allowedOrigins = new Set<string>();
  const rawOrigins = process.env.APP_ORIGIN?.trim();
  if (rawOrigins) {
    for (const entry of rawOrigins.split(',')) {
      const cleaned = entry.trim().replace(/\/+$/, '');
      if (cleaned) allowedOrigins.add(cleaned);
    }
  }
  if (process.env.NODE_ENV !== 'production') {
    allowedOrigins.add(`http://127.0.0.1:${port}`);
    allowedOrigins.add(`http://localhost:${port}`);
  } else if (allowedOrigins.size === 0) {
    allowedOrigins.add(`http://127.0.0.1:${port}`);
    allowedOrigins.add(`http://localhost:${port}`);
  }

  const rawProxy = Number(process.env.TRUST_PROXY_HOPS?.trim() || '0');
  const trustProxyHops =
    Number.isInteger(rawProxy) && rawProxy >= 0 && rawProxy <= 10 ? rawProxy : 0;

  const rawCookieSecure = process.env.COOKIE_SECURE?.trim().toLowerCase();
  const cookieSecureOverride =
    rawCookieSecure === 'true'
      ? true
      : rawCookieSecure === 'false'
        ? false
        : null;

  return {
    googleClientId,
    adminGoogleEmails,
    authDbPath,
    sessionTtlDays,
    sessionTtlMs: sessionTtlDays * 24 * 60 * 60 * 1000,
    allowedOrigins,
    trustProxyHops,
    cookieSecureOverride,
  };
}

export function isProtectedAdminEmail(email: string, config: AuthConfig): boolean {
  return config.adminGoogleEmails.has(normalizeEmail(email));
}
