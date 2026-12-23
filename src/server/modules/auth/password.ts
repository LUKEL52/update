import crypto from 'node:crypto';
import type { PasswordHasher } from './index.ts';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

function deriveScrypt(
  password: string,
  salt: Buffer,
  n: number,
  r: number,
  p: number,
  keyLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keyLength, { N: n, r, p }, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

/**
 * Production scrypt password hasher with per-user random salt and timing-safe verify.
 * Stored format: scrypt$<N>$<r>$<p>$<saltHex>$<hashHex>
 */
export const scryptPasswordHasher: PasswordHasher = {
  async hash(plainPassword: string): Promise<string> {
    const salt = crypto.randomBytes(SALT_BYTES);
    const derived = await deriveScrypt(plainPassword, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P, KEY_LENGTH);
    return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
  },

  async verify(plainPassword: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') {
      return false;
    }

    const n = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const saltHex = parts[4];
    const expectedHex = parts[5];

    if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) {
      return false;
    }
    if (!saltHex || !expectedHex || expectedHex.length % 2 !== 0) {
      return false;
    }

    try {
      const salt = Buffer.from(saltHex, 'hex');
      const expected = Buffer.from(expectedHex, 'hex');
      const actual = await deriveScrypt(plainPassword, salt, n, r, p, expected.length);
      if (actual.length !== expected.length) {
        return false;
      }
      return crypto.timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  },
};
