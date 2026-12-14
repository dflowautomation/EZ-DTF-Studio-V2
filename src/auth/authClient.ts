export type AuthUserRole = 'admin' | 'subscriber';
export type AuthUserStatus = 'active' | 'inactive' | 'expired';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: AuthUserRole;
  status: AuthUserStatus;
  effectiveStatus: AuthUserStatus;
  subscriptionExpiresAt: string | null;
  hasPassword: boolean;
  hasGoogle: boolean;
  lastLoginAt: string | null;
}

export interface AdminSubscriberRecord extends AuthUser {
  createdAt: string;
  updatedAt: string;
  activeSessionCount: number;
  isProtectedAdmin: boolean;
}

export interface AuthConfigResponse {
  googleClientId: string | null;
  googleEnabled: boolean;
}

export class AuthApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
    this.code = code;
  }
}

async function requestAuthJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  let data: { error?: string; code?: string } | null = null;
  try {
    data = (await resp.json()) as { error?: string; code?: string };
  } catch {
    data = null;
  }

  if (!resp.ok) {
    throw new AuthApiError(
      resp.status,
      data?.code || 'REQUEST_FAILED',
      data?.error || `Request failed with status ${resp.status}.`
    );
  }

  return data as T;
}

export async function fetchAuthConfig(): Promise<AuthConfigResponse> {
  return requestAuthJson<AuthConfigResponse>('/api/auth/config', { method: 'GET' });
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const res = await requestAuthJson<{ authenticated: true; user: AuthUser }>('/api/auth/me', {
    method: 'GET',
  });
  return res.user;
}

export async function loginWithPassword(email: string, password: string): Promise<AuthUser> {
  const res = await requestAuthJson<{ authenticated: true; user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return res.user;
}

export async function loginWithGoogle(credential: string): Promise<AuthUser> {
  const res = await requestAuthJson<{ authenticated: true; user: AuthUser }>('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  });
  return res.user;
}

export async function logoutSession(): Promise<void> {
  await requestAuthJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export async function adminListSubscribers(params?: {
  q?: string;
  status?: AuthUserStatus | 'all';
}): Promise<AdminSubscriberRecord[]> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  const query = qs.toString();
  const res = await requestAuthJson<{ users: AdminSubscriberRecord[] }>(
    `/api/admin/subscribers${query ? `?${query}` : ''}`,
    { method: 'GET' }
  );
  return res.users;
}

export async function adminCreateSubscriber(payload: {
  email: string;
  displayName?: string | null;
  password?: string | null;
  status?: AuthUserStatus;
  subscriptionExpiresAt?: string | null;
}): Promise<AdminSubscriberRecord> {
  const res = await requestAuthJson<{ user: AdminSubscriberRecord }>('/api/admin/subscribers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function adminUpdateSubscriber(
  id: string,
  payload: {
    displayName?: string | null;
    status?: AuthUserStatus;
    subscriptionExpiresAt?: string | null;
    password?: string;
    clearPassword?: boolean;
  }
): Promise<AdminSubscriberRecord> {
  const res = await requestAuthJson<{ user: AdminSubscriberRecord }>(
    `/api/admin/subscribers/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return res.user;
}

export async function adminDeleteSubscriber(id: string): Promise<void> {
  await requestAuthJson<{ ok: boolean }>(
    `/api/admin/subscribers/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export async function adminRevokeSubscriberSessions(id: string): Promise<number> {
  const res = await requestAuthJson<{ ok: boolean; revokedCount: number }>(
    `/api/admin/subscribers/${encodeURIComponent(id)}/revoke-sessions`,
    { method: 'POST' }
  );
  return res.revokedCount;
}
