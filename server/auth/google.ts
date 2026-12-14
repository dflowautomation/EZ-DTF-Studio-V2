import { OAuth2Client } from 'google-auth-library';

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

const VALID_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

let cachedClientId: string | null = null;
let cachedOAuthClient: OAuth2Client | null = null;

function getOAuthClient(clientId: string): OAuth2Client {
  if (cachedOAuthClient && cachedClientId === clientId) {
    return cachedOAuthClient;
  }
  cachedClientId = clientId;
  cachedOAuthClient = new OAuth2Client(clientId);
  return cachedOAuthClient;
}

export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string
): Promise<VerifiedGoogleIdentity> {
  const client = getOAuthClient(clientId);
  let payload;
  try {
    const ticket = await client.verifyIdToken({
      idToken,
      audience: clientId,
    });
    payload = ticket.getPayload();
  } catch {
    throw new GoogleTokenError(
      'INVALID_GOOGLE_TOKEN',
      401,
      'Google sign-in token is invalid or expired. Please try again.'
    );
  }

  if (
    !payload ||
    !payload.sub ||
    !payload.email ||
    !payload.iss ||
    !VALID_ISSUERS.has(payload.iss) ||
    payload.aud !== clientId
  ) {
    throw new GoogleTokenError(
      'INVALID_GOOGLE_TOKEN',
      401,
      'Google sign-in token could not be verified.'
    );
  }

  if (payload.email_verified !== true) {
    throw new GoogleTokenError(
      'GOOGLE_EMAIL_UNVERIFIED',
      403,
      'Your Google account email must be verified before signing in.'
    );
  }

  return {
    sub: payload.sub,
    email: payload.email.trim(),
    displayName: payload.name?.trim() || null,
    avatarUrl: payload.picture?.trim() || null,
  };
}
