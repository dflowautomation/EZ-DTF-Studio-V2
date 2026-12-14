import { isProtectedAdminEmail, type AuthConfig } from './config.ts';

export type UserRole = 'admin' | 'subscriber';
export type UserStatus = 'active' | 'inactive' | 'expired';

export interface UserRecord {
  id: string;
  email: string;
  normalizedEmail: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: UserRole;
  status: UserStatus;
  subscriptionExpiresAt: string | null;
  passwordHash: string | null;
  googleSub: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: UserRole;
  status: UserStatus;
  effectiveStatus: UserStatus;
  subscriptionExpiresAt: string | null;
  hasPassword: boolean;
  hasGoogle: boolean;
  lastLoginAt: string | null;
}

export interface AdminUserView extends PublicUser {
  createdAt: string;
  updatedAt: string;
  activeSessionCount: number;
  isProtectedAdmin: boolean;
}

export interface CreateSubscriberInput {
  email: string;
  displayName?: string | null;
  passwordHash?: string | null;
  status?: UserStatus;
  subscriptionExpiresAt?: string | null;
}

export interface UpdateSubscriberInput {
  displayName?: string | null;
  status?: UserStatus;
  subscriptionExpiresAt?: string | null;
  passwordHash?: string | null;
}

export interface CreateSessionInput {
  userId: string;
  tokenHash: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
}

export function computeEffectiveStatus(user: UserRecord, nowMs = Date.now()): UserStatus {
  if (user.role === 'admin') {
    return user.status === 'active' ? 'active' : user.status;
  }
  if (user.status === 'inactive') return 'inactive';
  if (user.status === 'expired') return 'expired';
  if (user.subscriptionExpiresAt) {
    const expMs = Date.parse(user.subscriptionExpiresAt);
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      return 'expired';
    }
  }
  return 'active';
}

export function isUserEntitled(user: UserRecord, nowMs = Date.now()): boolean {
  return computeEffectiveStatus(user, nowMs) === 'active';
}

export function toPublicUser(user: UserRecord, nowMs = Date.now()): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    role: user.role,
    status: user.status,
    effectiveStatus: computeEffectiveStatus(user, nowMs),
    subscriptionExpiresAt: user.subscriptionExpiresAt,
    hasPassword: Boolean(user.passwordHash),
    hasGoogle: Boolean(user.googleSub),
    lastLoginAt: user.lastLoginAt,
  };
}

export function toAdminUserView(
  user: UserRecord,
  activeSessionCount: number,
  config: AuthConfig,
  nowMs = Date.now()
): AdminUserView {
  return {
    ...toPublicUser(user, nowMs),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    activeSessionCount,
    isProtectedAdmin: isProtectedAdminEmail(user.email, config),
  };
}

export function normalizeExpiryInput(
  raw: unknown
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Expiration date must be a valid date string or null.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };

  // Normalize HTML <input type="date"> values ("YYYY-MM-DD") to end-of-day UTC
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const iso = `${trimmed}T23:59:59.999Z`;
    const parsed = Date.parse(iso);
    if (!Number.isFinite(parsed)) {
      return { ok: false, error: 'Invalid expiration date.' };
    }
    return { ok: true, value: new Date(parsed).toISOString() };
  }

  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: 'Invalid expiration date format.' };
  }
  return { ok: true, value: new Date(parsed).toISOString() };
}

export interface AuthStore {
  getUserById(id: string): Promise<UserRecord | null>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  upsertAdminFromGoogle(params: {
    email: string;
    googleSub: string;
    displayName: string | null;
    avatarUrl: string | null;
  }): Promise<UserRecord>;
  bindGoogleLogin(params: {
    userId: string;
    googleSub: string;
    displayName: string | null;
    avatarUrl: string | null;
  }): Promise<UserRecord>;
  recordLogin(userId: string): Promise<void>;
  listUsers(
    config: AuthConfig,
    filters?: { q?: string; status?: UserStatus | 'all' }
  ): Promise<AdminUserView[]>;
  createSubscriber(input: CreateSubscriberInput): Promise<UserRecord>;
  updateSubscriber(id: string, input: UpdateSubscriberInput): Promise<UserRecord | null>;
  deleteSubscriber(id: string): Promise<boolean>;
  createSession(input: CreateSessionInput): Promise<SessionRecord>;
  getSessionWithUserByTokenHash(
    tokenHash: string
  ): Promise<{ session: SessionRecord; user: UserRecord } | null>;
  touchSession(sessionId: string, newExpiresAt?: string): Promise<void>;
  revokeSessionById(sessionId: string, reason: string): Promise<void>;
  revokeSessionByTokenHash(tokenHash: string, reason: string): Promise<void>;
  revokeAllUserSessions(userId: string, reason: string): Promise<number>;
  pruneExpiredSessions(): Promise<number>;
  close(): void;
}
