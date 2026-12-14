export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export class GoogleTokenError extends Error {
  code: 'INVALID_GOOGLE_TOKEN' | 'GOOGLE_EMAIL_UNVERIFIED';
  status: 401 | 403;

  constructor(
    code: 'INVALID_GOOGLE_TOKEN' | 'GOOGLE_EMAIL_UNVERIFIED',
    status: 401 | 403,
    message: string
  ) {
    super(message);
    this.name = 'GoogleTokenError';
    this.code = code;
    this.status = status;
  }
}

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const CLOCK_SKEW_SEC = 60;
const DEFAULT_JWKS_TTL_MS = 60 * 60 * 1000;

interface GoogleJwk extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface GoogleJwtPayload {
  iss?: string;
  aud?: string | string[];
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
  exp?: number;
  nbf?: number;
}

let cachedJwks: { keys: Map<string, CryptoKey>; expiresAtMs: number } | null = null;

function decodeBase64UrlToBytes(segment: string): Uint8Array<ArrayBuffer> {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = decodeBase64UrlToBytes(segment);
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

function parseMaxAgeMs(cacheControlHeader: string | null): number {
  if (!cacheControlHeader) return DEFAULT_JWKS_TTL_MS;
  const match = cacheControlHeader.match(/max-age=(\d+)/i);
  if (!match) return DEFAULT_JWKS_TTL_MS;
  const sec = Number(match[1]);
  if (!Number.isFinite(sec) || sec <= 0) return DEFAULT_JWKS_TTL_MS;
  return Math.min(24 * 60 * 60 * 1000, Math.max(60_000, sec * 1000));
}

async function fetchGoogleSigningKeys(forceRefresh = false): Promise<Map<string, CryptoKey>> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && now < cachedJwks.expiresAtMs) {
    return cachedJwks.keys;
  }

  const resp = await fetch(GOOGLE_CERTS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    if (cachedJwks) {
      return cachedJwks.keys;
    }
    throw new Error(`Failed to fetch Google JWKS (HTTP ${resp.status})`);
  }

  const body = (await resp.json()) as { keys?: GoogleJwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of body.keys ?? []) {
    if (!jwk.kid || jwk.kty !== 'RSA') continue;
    try {
      const cryptoKey = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      );
      keys.set(jwk.kid, cryptoKey);
    } catch {
      // Skip malformed/unsupported key entry
    }
  }

  const ttlMs = parseMaxAgeMs(resp.headers.get('cache-control'));
  cachedJwks = {
    keys,
    expiresAtMs: now + ttlMs,
  };
  return keys;
}

function invalidTokenError(message = 'Google sign-in token is invalid or expired. Please try again.'): GoogleTokenError {
  return new GoogleTokenError('INVALID_GOOGLE_TOKEN', 401, message);
}

export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string
): Promise<VerifiedGoogleIdentity> {
  const segments = idToken.split('.');
  if (segments.length !== 3 || !segments[0] || !segments[1] || !segments[2]) {
    throw invalidTokenError();
  }

  const [headerB64, payloadB64, sigB64] = segments;

  let header: JwtHeader;
  let payload: GoogleJwtPayload;
  let signature: Uint8Array<ArrayBuffer>;
  try {
    header = decodeBase64UrlJson<JwtHeader>(headerB64);
    payload = decodeBase64UrlJson<GoogleJwtPayload>(payloadB64);
    signature = decodeBase64UrlToBytes(sigB64);
  } catch {
    throw invalidTokenError();
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw invalidTokenError('Google sign-in token could not be verified.');
  }

  let keys = await fetchGoogleSigningKeys(false);
  let publicKey = keys.get(header.kid);
  if (!publicKey) {
    // Key rotation may have occurred; force refresh JWKS once
    keys = await fetchGoogleSigningKeys(true);
    publicKey = keys.get(header.kid);
  }

  if (!publicKey) {
    throw invalidTokenError('Google sign-in signing key could not be matched.');
  }

  const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const verified = await crypto.subtle.verify(
    { name: 'RSASSA-PKCS1-v1_5' },
    publicKey,
    signature,
    signedData
  );
  if (!verified) {
    throw invalidTokenError('Google sign-in signature verification failed.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    payload.exp + CLOCK_SKEW_SEC <= nowSec
  ) {
    throw invalidTokenError('Google sign-in token has expired. Please try again.');
  }
  if (
    typeof payload.nbf === 'number' &&
    Number.isFinite(payload.nbf) &&
    payload.nbf - CLOCK_SKEW_SEC > nowSec
  ) {
    throw invalidTokenError('Google sign-in token is not valid yet.');
  }

  const audMatch = Array.isArray(payload.aud)
    ? payload.aud.includes(clientId)
    : payload.aud === clientId;

  if (
    !payload.sub ||
    !payload.email ||
    !payload.iss ||
    !VALID_ISSUERS.has(payload.iss) ||
    !audMatch
  ) {
    throw invalidTokenError('Google sign-in token could not be verified.');
  }

  if (payload.email_verified !== true && payload.email_verified !== 'true') {
    throw new GoogleTokenError(
      'GOOGLE_EMAIL_UNVERIFIED',
      403,
      'Your Google account email must be verified before signing in.'
    );
  }

  return {
    sub: payload.sub,
    email: payload.email.trim(),
    displayName: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null,
    avatarUrl:
      typeof payload.picture === 'string' && payload.picture.trim()
        ? payload.picture.trim()
        : null,
  };
}
