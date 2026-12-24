import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';

export const RECOVERY_CODE_COUNT = 8;

// Public selector lets the DB select one verifier (no scan of eight expensive
// Argon2 hashes). Each code has an independent 128-bit random private part.
export function parseRecoveryCode(input: unknown): { selector: string; secret: string } | null {
  if (typeof input !== 'string' || input.length !== 39) return null;
  const match = /^([0-9a-f]{16})\.([A-Za-z0-9_-]{22})$/.exec(input);
  if (!match) return null;
  const secret = match[2];
  const decoded = Buffer.from(secret, 'base64url');
  if (decoded.length !== 16 || decoded.toString('base64url') !== secret) return null;
  return { selector: match[1], secret };
}

export async function newRecoveryCodes() {
  const codes: string[] = [];
  const verifiers: { selector: string; codeHash: string }[] = [];
  const selectors = new Set<string>();
  try {
    while (codes.length < RECOVERY_CODE_COUNT) {
      const selector = randomBytes(8).toString('hex');
      if (selectors.has(selector)) continue;
      selectors.add(selector);
      const secret = randomBytes(16).toString('base64url');
      const codeHash = await argon2.hash(secret, { type: argon2.argon2id });
      codes.push(`${selector}.${secret}`);
      verifiers.push({ selector, codeHash });
    }
    return { codes, verifiers };
  } catch {
    throw new Error('Two-factor recovery code generation unavailable');
  }
}

export async function verifyRecoverySecret(codeHash: string, secret: string): Promise<boolean> {
  try {
    return await argon2.verify(codeHash, secret);
  } catch {
    throw new Error('Two-factor recovery verification unavailable');
  }
}
