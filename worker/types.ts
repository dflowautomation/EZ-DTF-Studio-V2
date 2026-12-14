export const COOKIE_NAME = 'ezdtf_sid';

export const DEFAULT_ADMIN_GOOGLE_EMAILS = [
  'donatello0214@gmail.com',
  'dflowautomation@gmail.com',
] as const;

export interface D1ResultMeta {
  changes?: number;
  duration?: number;
  last_row_id?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta?: D1ResultMeta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<Array<D1Result<T>>>;
  exec?(query: string): Promise<unknown>;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface ScheduledEvent {
  cron: string;
  scheduledTime: number;
}

export interface WorkerEnv {
  DB: D1Database;
  GOOGLE_CLIENT_ID?: string;
  ADMIN_GOOGLE_EMAILS?: string;
  APP_ORIGIN?: string;
  SESSION_TTL_DAYS?: string;
  COOKIE_SECURE?: string;
  AI_PROVIDER?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_IMAGE_MODEL?: string;
  OPENROUTER_VECTOR_MODEL?: string;
  OPENROUTER_APP_NAME?: string;
  OPENROUTER_SITE_URL?: string;
  GEMINI_API_KEY?: string;
}

export interface WorkerAuthConfig {
  googleClientId: string | null;
  adminGoogleEmails: Set<string>;
  sessionTtlDays: number;
  sessionTtlMs: number;
  allowedOrigins: Set<string>;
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

export function getWorkerAuthConfig(env: WorkerEnv, requestOrigin: string): WorkerAuthConfig {
  const googleClientId = env.GOOGLE_CLIENT_ID?.trim() || null;

  const rawAdminList = env.ADMIN_GOOGLE_EMAILS?.trim();
  const parsedAdmins = rawAdminList
    ? rawAdminList
        .split(',')
        .map((e) => normalizeEmail(e))
        .filter(Boolean)
    : [...DEFAULT_ADMIN_GOOGLE_EMAILS];

  const adminGoogleEmails = new Set<string>([
    ...DEFAULT_ADMIN_GOOGLE_EMAILS,
    ...parsedAdmins,
  ]);

  const rawTtl = Number(env.SESSION_TTL_DAYS?.trim() || '30');
  const sessionTtlDays =
    Number.isFinite(rawTtl) && rawTtl >= 1 && rawTtl <= 365 ? Math.floor(rawTtl) : 30;

  const allowedOrigins = new Set<string>();
  const rawOrigins = env.APP_ORIGIN?.trim();
  if (rawOrigins) {
    for (const entry of rawOrigins.split(',')) {
      const cleaned = entry.trim().replace(/\/+$/, '');
      if (cleaned) allowedOrigins.add(cleaned);
    }
  }
  if (requestOrigin) {
    allowedOrigins.add(requestOrigin.replace(/\/+$/, ''));
  }

  const rawCookieSecure = env.COOKIE_SECURE?.trim().toLowerCase();
  const cookieSecureOverride =
    rawCookieSecure === 'true'
      ? true
      : rawCookieSecure === 'false'
        ? false
        : null;

  return {
    googleClientId,
    adminGoogleEmails,
    sessionTtlDays,
    sessionTtlMs: sessionTtlDays * 24 * 60 * 60 * 1000,
    allowedOrigins,
    cookieSecureOverride,
  };
}

export function isProtectedAdminEmail(email: string, config: WorkerAuthConfig): boolean {
  return config.adminGoogleEmails.has(normalizeEmail(email));
}
