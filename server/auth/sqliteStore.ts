import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeEmail, type AuthConfig } from './config.ts';
import {
  computeEffectiveStatus,
  toAdminUserView,
  type AdminUserView,
  type AuthStore,
  type CreateSessionInput,
  type CreateSubscriberInput,
  type SessionRecord,
  type UpdateSubscriberInput,
  type UserRecord,
  type UserRole,
  type UserStatus,
} from './store.ts';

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

export class SqliteAuthStore implements AuthStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        normalized_email TEXT NOT NULL UNIQUE,
        display_name TEXT,
        avatar_url TEXT,
        role TEXT NOT NULL DEFAULT 'subscriber' CHECK (role IN ('admin', 'subscriber')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'expired')),
        subscription_expires_at TEXT,
        password_hash TEXT,
        google_sub TEXT UNIQUE,
        last_login_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        user_agent TEXT,
        ip_address TEXT,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        revoke_reason TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user_active
        ON sessions(user_id) WHERE revoked_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_sessions_expires
        ON sessions(expires_at);
    `);
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as SqlUserRow | undefined;
    return row ? mapUserRow(row) : null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const norm = normalizeEmail(email);
    const row = this.db
      .prepare('SELECT * FROM users WHERE normalized_email = ?')
      .get(norm) as SqlUserRow | undefined;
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
      this.db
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
        .run(
          params.email.trim(),
          params.googleSub,
          params.displayName,
          params.avatarUrl,
          now,
          now,
          existing.id
        );
      return (await this.getUserById(existing.id))!;
    }

    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO users (
          id, email, normalized_email, display_name, avatar_url,
          role, status, subscription_expires_at, password_hash, google_sub,
          last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'admin', 'active', NULL, NULL, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.email.trim(),
        norm,
        params.displayName,
        params.avatarUrl,
        params.googleSub,
        now,
        now,
        now
      );
    return (await this.getUserById(id))!;
  }

  async bindGoogleLogin(params: {
    userId: string;
    googleSub: string;
    displayName: string | null;
    avatarUrl: string | null;
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE users
           SET google_sub = COALESCE(google_sub, ?),
               display_name = COALESCE(display_name, ?),
               avatar_url = COALESCE(?, avatar_url),
               last_login_at = ?,
               updated_at = ?
         WHERE id = ?`
      )
      .run(
        params.googleSub,
        params.displayName,
        params.avatarUrl,
        now,
        now,
        params.userId
      );
    return (await this.getUserById(params.userId))!;
  }

  async recordLogin(userId: string): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')
      .run(now, now, userId);
  }

  async listUsers(
    config: AuthConfig,
    filters?: { q?: string; status?: UserStatus | 'all' }
  ): Promise<AdminUserView[]> {
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const rows = this.db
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
      .all(nowIso) as unknown as Array<SqlUserRow & { active_session_count: number }>;

    const query = filters?.q?.trim().toLowerCase() || '';
    const statusFilter = filters?.status && filters.status !== 'all' ? filters.status : null;

    const views: AdminUserView[] = [];
    for (const row of rows) {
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
    const id = randomUUID();
    const email = input.email.trim();
    const norm = normalizeEmail(email);
    const displayName = input.displayName?.trim() || null;
    const status: UserStatus = input.status ?? 'active';
    const expiresAt = input.subscriptionExpiresAt ?? null;
    const passwordHash = input.passwordHash ?? null;

    this.db
      .prepare(
        `INSERT INTO users (
          id, email, normalized_email, display_name, avatar_url,
          role, status, subscription_expires_at, password_hash, google_sub,
          last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, NULL, 'subscriber', ?, ?, ?, NULL, NULL, ?, ?)`
      )
      .run(id, email, norm, displayName, status, expiresAt, passwordHash, now, now);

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

    this.db
      .prepare(
        `UPDATE users
           SET display_name = ?,
               status = ?,
               subscription_expires_at = ?,
               password_hash = ?,
               updated_at = ?
         WHERE id = ?`
      )
      .run(nextDisplayName, nextStatus, nextExpiresAt, nextPasswordHash, now, id);

    return this.getUserById(id);
  }

  async deleteSubscriber(id: string): Promise<boolean> {
    const result = this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO sessions (
          id, user_id, token_hash, user_agent, ip_address,
          created_at, last_seen_at, expires_at, revoked_at, revoke_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`
      )
      .run(
        id,
        input.userId,
        input.tokenHash,
        input.userAgent,
        input.ipAddress,
        now,
        now,
        input.expiresAt
      );

    const row = this.db
      .prepare('SELECT * FROM sessions WHERE id = ?')
      .get(id) as unknown as SqlSessionRow;
    return mapSessionRow(row);
  }

  async getSessionWithUserByTokenHash(
    tokenHash: string
  ): Promise<{ session: SessionRecord; user: UserRecord } | null> {
    const sessionRow = this.db
      .prepare('SELECT * FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as SqlSessionRow | undefined;
    if (!sessionRow) return null;

    const userRow = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(sessionRow.user_id) as SqlUserRow | undefined;
    if (!userRow) return null;

    return {
      session: mapSessionRow(sessionRow),
      user: mapUserRow(userRow),
    };
  }

  async touchSession(sessionId: string, newExpiresAt?: string): Promise<void> {
    const now = new Date().toISOString();
    if (newExpiresAt) {
      this.db
        .prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?')
        .run(now, newExpiresAt, sessionId);
    } else {
      this.db
        .prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?')
        .run(now, sessionId);
    }
  }

  async revokeSessionById(sessionId: string, reason: string): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE sessions
           SET revoked_at = COALESCE(revoked_at, ?),
               revoke_reason = COALESCE(revoke_reason, ?)
         WHERE id = ?`
      )
      .run(now, reason, sessionId);
  }

  async revokeSessionByTokenHash(tokenHash: string, reason: string): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE sessions
           SET revoked_at = COALESCE(revoked_at, ?),
               revoke_reason = COALESCE(revoke_reason, ?)
         WHERE token_hash = ?`
      )
      .run(now, reason, tokenHash);
  }

  async revokeAllUserSessions(userId: string, reason: string): Promise<number> {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE sessions
           SET revoked_at = ?,
               revoke_reason = ?
         WHERE user_id = ? AND revoked_at IS NULL`
      )
      .run(now, reason, userId);
    return Number(res.changes);
  }

  async pruneExpiredSessions(): Promise<number> {
    const now = new Date().toISOString();
    const res = this.db
      .prepare('DELETE FROM sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL')
      .run(now);
    return Number(res.changes);
  }

  close(): void {
    this.db.close();
  }
}
