const PBKDF2_ITERATIONS = 100_000;
const SALT_LEN = 16;
const HASH_BITS = 256;
const HASH_BYTES = HASH_BITS / 8;

const encoder = new TextEncoder();

// Dummy salt used when a user does not exist or has no password so timing stays uniform.
const DUMMY_SALT = new Uint8Array([
  101, 122, 100, 116, 102, 95, 100, 117, 109, 109, 121, 95, 115, 97, 108, 116,
]);

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(b64);
    const out = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function pbkdf2Sha256(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  bits: number
): Promise<Uint8Array<ArrayBuffer>> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations,
    },
    keyMaterial,
    bits
  );
  return new Uint8Array(derivedBits);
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
  const salt = new Uint8Array(new ArrayBuffer(SALT_LEN));
  crypto.getRandomValues(salt);
  const derived = await pbkdf2Sha256(password, salt, PBKDF2_ITERATIONS, HASH_BITS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string | null
): Promise<boolean> {
  if (!storedHash) {
    await pbkdf2Sha256(password, DUMMY_SALT, PBKDF2_ITERATIONS, HASH_BITS);
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') {
    await pbkdf2Sha256(password, DUMMY_SALT, PBKDF2_ITERATIONS, HASH_BITS);
    return false;
  }

  const iterations = Number(parts[1]);
  if (
    !Number.isInteger(iterations) ||
    iterations < 10_000 ||
    iterations > 1_000_000
  ) {
    await pbkdf2Sha256(password, DUMMY_SALT, PBKDF2_ITERATIONS, HASH_BITS);
    return false;
  }

  const salt = fromBase64(parts[2]);
  const expected = fromBase64(parts[3]);
  if (!salt || !expected || salt.length === 0 || expected.length !== HASH_BYTES) {
    await pbkdf2Sha256(password, DUMMY_SALT, PBKDF2_ITERATIONS, HASH_BITS);
    return false;
  }

  const derived = await pbkdf2Sha256(password, salt, iterations, expected.length * 8);
  return constantTimeEqual(derived, expected);
}
