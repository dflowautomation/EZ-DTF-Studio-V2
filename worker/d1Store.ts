import {
  isProtectedAdminEmail,
  normalizeEmail,
  type D1Database,
  type WorkerAuthConfig,
} from './types.ts';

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

interface SqlUserRow {
  id: string;
  email: string;
  normalized_email: string;
  display_name: string | null;
  avatar_url: string | null;
  role: UserRole;
  status: UserStatus;
  subscription_expires_at: string | null;
  password_hash: string | null;
  google_sub: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SqlSessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent: string | null;
  ip_address: string | null;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoke_reason: string | null;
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
  config: WorkerAuthConfig,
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

function mapUserRow(row: SqlUserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    normalizedEmail: row.normalized_email,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    role: row.role,
    status: row.status,
    subscriptionExpiresAt: row.subscription_expires_at,
    passwordHash: row.password_hash,
    googleSub: row.google_sub,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSessionRow(row: SqlSessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    userAgent: row.user_agent,
    ipAddress: row.ip_address,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    revokeReason: row.revoke_reason,
  };
}

export class D1AuthStore {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const row = await this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .bind(id)
      .first<SqlUserRow>();
    return row ? mapUserRow(row) : null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const norm = normalizeEmail(email);
    const row = await this.db
      .prepare('SELECT * FROM users WHERE normalized_email = ?')
      .bind(norm)
      .first<SqlUserRow>();
    return row ? mapUserRow(row) : null;
  }

  async upsertAdminFromGoogle(params: {
    email: string;
    googleSub: string;
    displayName: string | null;
    avatarUrl: string | null;
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    const norm = normalizeEmail(params.email);
    const existing = await this.getUserByEmail(norm);

    if (existing) {
      await this.db
        .prepare(
          `UPDATE users
             SET email = ?,
                 role = 'admin',
                 status = 'active',
                 google_sub = COALESCE(google_sub, ?),
                 display_name = COALESCE(?, display_name),
                 avatar_url = COALESCE(?, avatar_url),
                 last_login_at = ?,
                 updated_at = ?
           WHERE id = ?`
        )
        .bind(
          params.email.trim(),
          params.googleSub,
          params.displayName,
          params.avatarUrl,
          now,
          now,
          existing.id
        )
        .run();
      return (await this.getUserById(existing.id))!;
    }

    const id = crypto.randomUUID();
    await this.db
      .prepare(
        `INSERT INTO users (
          id, email, normalized_email, display_name, avatar_url,
          role, status, subscription_expires_at, password_hash, google_sub,
          last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'admin', 'active', NULL, NULL, ?, ?, ?, ?)`
      )
      .bind(
        id,
        params.email.trim(),
        norm,
        params.displayName,
        params.avatarUrl,
        params.googleSub,
        now,
        now,
        now
      )
      .run();
    return (await this.getUserById(id))!;
  }

  async bindGoogleLogin(params: {
    userId: string;
    googleSub: string;
    displayName: string | null;
    avatarUrl: string | null;
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE users
           SET google_sub = COALESCE(google_sub, ?),
               display_name = COALESCE(display_name, ?),
               avatar_url = COALESCE(?, avatar_url),
               last_login_at = ?,
               updated_at = ?
         WHERE id = ?`
      )
      .bind(
        params.googleSub,
        params.displayName,
        params.avatarUrl,
        now,
        now,
        params.userId
      )
      .run();
    return (await this.getUserById(params.userId))!;
  }

  async recordLogin(userId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')
      .bind(now, now, userId)
      .run();
  }

  async listUsers(
    config: WorkerAuthConfig,
    filters?: { q?: string; status?: UserStatus | 'all' }
  ): Promise<AdminUserView[]> {
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const result = await this.db
      .prepare(
        `SELECT u.*,
                (
                  SELECT COUNT(*)
                  FROM sessions s
                  WHERE s.user_id = u.id
                    AND s.revoked_at IS NULL
                    AND s.expires_at > ?
                ) AS active_session_count
         FROM users u
         ORDER BY CASE WHEN u.role = 'admin' THEN 0 ELSE 1 END,
                  u.created_at DESC`
      )
      .bind(nowIso)
      .all<SqlUserRow & { active_session_count: number }>();

    const query = filters?.q?.trim().toLowerCase() || '';
    const statusFilter = filters?.status && filters.status !== 'all' ? filters.status : null;

    const views: AdminUserView[] = [];
    for (const row of result.results ?? []) {
      const user = mapUserRow(row);
      const eff = computeEffectiveStatus(user, nowMs);
      if (statusFilter && eff !== statusFilter) continue;
      if (query) {
        const hay = `${user.email} ${user.displayName ?? ''}`.toLowerCase();
        if (!hay.includes(query)) continue;
      }
      views.push(toAdminUserView(user, Number(row.active_session_count || 0), config, nowMs));
    }
    return views;
  }

  async createSubscriber(input: CreateSubscriberInput): Promise<UserRecord> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const email = input.email.trim();
    const norm = normalizeEmail(email);
    const displayName = input.displayName?.trim() || null;
    const status: UserStatus = input.status ?? 'active';
    const expiresAt = input.subscriptionExpiresAt ?? null;
    const passwordHash = input.passwordHash ?? null;

    await this.db
      .prepare(
        `INSERT INTO users (
          id, email, normalized_email, display_name, avatar_url,
          role, status, subscription_expires_at, password_hash, google_sub,
          last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, NULL, 'subscriber', ?, ?, ?, NULL, NULL, ?, ?)`
      )
      .bind(id, email, norm, displayName, status, expiresAt, passwordHash, now, now)
      .run();

    return (await this.getUserById(id))!;
  }

  async updateSubscriber(id: string, input: UpdateSubscriberInput): Promise<UserRecord | null> {
    const existing = await this.getUserById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextDisplayName =
      input.displayName !== undefined ? input.displayName?.trim() || null : existing.displayName;
    const nextStatus = input.status !== undefined ? input.status : existing.status;
    const nextExpiresAt =
      input.subscriptionExpiresAt !== undefined
        ? input.subscriptionExpiresAt
        : existing.subscriptionExpiresAt;
    const nextPasswordHash =
      input.passwordHash !== undefined ? input.passwordHash : existing.passwordHash;

    await this.db
      .prepare(
        `UPDATE users
           SET display_name = ?,
               status = ?,
               subscription_expires_at = ?,
               password_hash = ?,
               updated_at = ?
         WHERE id = ?`
      )
      .bind(nextDisplayName, nextStatus, nextExpiresAt, nextPasswordHash, now, id)
      .run();

    return this.getUserById(id);
  }

  async deleteSubscriber(id: string): Promise<boolean> {
    const res = await this.db
      .prepare('DELETE FROM users WHERE id = ?')
      .bind(id)
      .run();
    return Number(res.meta?.changes ?? 0) > 0;
  }

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await this.db
      .prepare(
        `INSERT INTO sessions (
          id, user_id, token_hash, user_agent, ip_address,
          created_at, last_seen_at, expires_at, revoked_at, revoke_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`
      )
      .bind(
        id,
        input.userId,
        input.tokenHash,
        input.userAgent,
        input.ipAddress,
        now,
        now,
        input.expiresAt
      )
      .run();

    return {
      id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: input.expiresAt,
      revokedAt: null,
      revokeReason: null,
    };
  }

  async getSessionWithUserByTokenHash(
    tokenHash: string
  ): Promise<{ session: SessionRecord; user: UserRecord } | null> {
    const sessionRow = await this.db
      .prepare('SELECT * FROM sessions WHERE token_hash = ?')
      .bind(tokenHash)
      .first<SqlSessionRow>();
    if (!sessionRow) return null;

    const userRow = await this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .bind(sessionRow.user_id)
      .first<SqlUserRow>();
    if (!userRow) return null;

    return {
      session: mapSessionRow(sessionRow),
      user: mapUserRow(userRow),
    };
  }

  async touchSession(sessionId: string, newExpiresAt?: string): Promise<void> {
    const now = new Date().toISOString();
    if (newExpiresAt) {
      await this.db
        .prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?')
        .bind(now, newExpiresAt, sessionId)
        .run();
    } else {
      await this.db
        .prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?')
        .bind(now, sessionId)
        .run();
    }
  }

  async revokeSessionById(sessionId: string, reason: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE sessions
           SET revoked_at = COALESCE(revoked_at, ?),
               revoke_reason = COALESCE(revoke_reason, ?)
         WHERE id = ?`
      )
      .bind(now, reason, sessionId)
      .run();
  }

  async revokeSessionByTokenHash(tokenHash: string, reason: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE sessions
           SET revoked_at = COALESCE(revoked_at, ?),
               revoke_reason = COALESCE(revoke_reason, ?)
         WHERE token_hash = ?`
      )
      .bind(now, reason, tokenHash)
      .run();
  }

  async revokeAllUserSessions(userId: string, reason: string): Promise<number> {
    const now = new Date().toISOString();
    const res = await this.db
      .prepare(
        `UPDATE sessions
           SET revoked_at = ?,
               revoke_reason = ?
         WHERE user_id = ? AND revoked_at IS NULL`
      )
      .bind(now, reason, userId)
      .run();
    return Number(res.meta?.changes ?? 0);
  }

  async pruneExpiredSessions(): Promise<number> {
    const now = new Date().toISOString();
    const res = await this.db
      .prepare('DELETE FROM sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL')
      .bind(now)
      .run();
    return Number(res.meta?.changes ?? 0);
  }
}
