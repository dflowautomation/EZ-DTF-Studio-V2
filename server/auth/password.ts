import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const SALT_LEN = 16;

// Precomputed dummy scrypt hash used when a user does not exist or has no password
// so response timing stays uniform and prevents email enumeration.
const DUMMY_SALT = Buffer.from('ezdtf_dummy_salt_16b', 'utf8').subarray(0, SALT_LEN);
const DUMMY_HASH = Buffer.alloc(KEY_LEN, 0);

function scryptAsync(
  password: string,
  salt: Buffer,
  keyLen: number,
  N: number,
  r: number,
  p: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLen, { N, r, p }, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string') {
    return 'Password must be a string.';
  }
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const derived = await scryptAsync(password, salt, KEY_LEN, SCRYPT_N, SCRYPT_R, SCRYPT_P);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string | null
): Promise<boolean> {
  if (!storedHash) {
    await scryptAsync(password, DUMMY_SALT, KEY_LEN, SCRYPT_N, SCRYPT_R, SCRYPT_P);
    timingSafeEqual(DUMMY_HASH, DUMMY_HASH);
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    await scryptAsync(password, DUMMY_SALT, KEY_LEN, SCRYPT_N, SCRYPT_R, SCRYPT_P);
    return false;
  }

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || N <= 0 || r <= 0 || p <= 0) {
    await scryptAsync(password, DUMMY_SALT, KEY_LEN, SCRYPT_N, SCRYPT_R, SCRYPT_P);
    return false;
  }

  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  if (salt.length === 0 || expected.length === 0) {
    await scryptAsync(password, DUMMY_SALT, KEY_LEN, SCRYPT_N, SCRYPT_R, SCRYPT_P);
    return false;
  }

  const derived = await scryptAsync(password, salt, expected.length, N, r, p);
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}
