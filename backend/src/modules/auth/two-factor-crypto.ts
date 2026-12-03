import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

// The Vault Agent renders a canonical, base64url-encoded 32-byte key.
// No environment-value or generated-key fallback: a missing key must fail closed.
export class TwoFactorCryptoError extends Error {
  constructor() {
    super('Two-factor encryption is unavailable or invalid');
  }
}

function decode(value: string, length: number): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new TwoFactorCryptoError();
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length !== length || decoded.toString('base64url') !== value) {
    throw new TwoFactorCryptoError();
  }
  return decoded;
}

export function readTwoFactorKey(path = process.env.TWO_FACTOR_ENCRYPTION_KEY_FILE): Buffer {
  try {
    if (!path) throw new TwoFactorCryptoError();
    return decode(readFileSync(path, 'utf8').trim(), 32);
  } catch {
    throw new TwoFactorCryptoError();
  }
}

export function validTotpSecret(value: unknown): value is string {
  return typeof value === 'string' && value.length === 32 && /^[A-Z2-7]{32}$/.test(value);
}

function associatedData(userId: string): Buffer {
  return Buffer.from(`ft-transcendence:totp:v1:${userId}`, 'utf8');
}

export function encryptTotpSecret(secret: string, userId: string, key: Buffer): string {
  try {
    if (!validTotpSecret(secret) || key.length !== 32) throw new TwoFactorCryptoError();
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
    cipher.setAAD(associatedData(userId));
    const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return ['v1', nonce, encrypted, cipher.getAuthTag()]
      .map(value => typeof value === 'string' ? value : value.toString('base64url'))
      .join('.');
  } catch {
    throw new TwoFactorCryptoError();
  }
}

export function decryptTotpSecret(envelope: string, userId: string, key: Buffer): string {
  try {
    const [version, nonce, ciphertext, tag, ...extra] = envelope.split('.');
    if (version !== 'v1' || !nonce || !ciphertext || !tag || extra.length || key.length !== 32) {
      throw new TwoFactorCryptoError();
    }
    const decipher = createDecipheriv('aes-256-gcm', key, decode(nonce, 12), { authTagLength: 16 });
    decipher.setAAD(associatedData(userId));
    decipher.setAuthTag(decode(tag, 16));
    const plaintext = Buffer.concat([decipher.update(decode(ciphertext, 32)), decipher.final()]).toString('utf8');
    if (!validTotpSecret(plaintext)) throw new TwoFactorCryptoError();
    return plaintext;
  } catch {
    // Never propagate crypto errors containing input or plaintext.
    throw new TwoFactorCryptoError();
  }
}
