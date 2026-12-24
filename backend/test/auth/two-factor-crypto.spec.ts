import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { decryptTotpSecret, encryptTotpSecret, readTwoFactorKey, TwoFactorCryptoError } from '../../src/modules/auth/two-factor/two-factor-crypto.js';

const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const key = Buffer.alloc(32, 7);

test('AES-GCM round trip uses unique nonces and no clear secret', () => {
  const a = encryptTotpSecret(secret, 'user-a', key);
  const b = encryptTotpSecret(secret, 'user-a', key);
  assert.notEqual(a, b);
  assert.ok(!a.includes(secret));
  assert.equal(decryptTotpSecret(a, 'user-a', key), secret);
  assert.equal(decryptTotpSecret(b, 'user-a', key), secret);
});

test('ciphertext is bound to the owning account and key', () => {
  const encrypted = encryptTotpSecret(secret, 'user-a', key);
  assert.throws(() => decryptTotpSecret(encrypted, 'user-b', key), TwoFactorCryptoError);
  assert.throws(() => decryptTotpSecret(encrypted, 'user-a', Buffer.alloc(32, 8)), TwoFactorCryptoError);
});

test('all envelope components reject tampering', () => {
  const parts = encryptTotpSecret(secret, 'user-a', key).split('.');
  for (let i = 1; i < parts.length; i++) {
    const modified = [...parts];
    const raw = Buffer.from(modified[i], 'base64url');
    raw[0] ^= 1;
    modified[i] = raw.toString('base64url');
    assert.throws(() => decryptTotpSecret(modified.join('.'), 'user-a', key), TwoFactorCryptoError);
  }
  for (const invalid of ['', 'v2.' + parts.slice(1).join('.'), parts.join('.') + '.extra']) {
    assert.throws(() => decryptTotpSecret(invalid, 'user-a', key), TwoFactorCryptoError);
  }
});

test('reject invalid secret and key formats', () => {
  for (const invalid of ['short', secret + '\n', secret.toLowerCase()]) {
    assert.throws(() => encryptTotpSecret(invalid, 'user-a', key), TwoFactorCryptoError);
  }
  assert.throws(() => encryptTotpSecret(secret, 'user-a', Buffer.alloc(31)), TwoFactorCryptoError);
});

test('read only the rendered key file; missing and malformed keys fail closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ft-2fa-test-'));
  try {
    const path = join(dir, 'key');
    assert.throws(() => readTwoFactorKey(path), TwoFactorCryptoError);
    for (const invalid of ['', 'not-a-key', Buffer.alloc(31).toString('base64url'), key.toString('base64url') + '=']) {
      writeFileSync(path, invalid, { mode: 0o600 });
      assert.throws(() => readTwoFactorKey(path), TwoFactorCryptoError);
    }
    writeFileSync(path, key.toString('base64url') + '\n', { mode: 0o600 });
    assert.deepEqual(readTwoFactorKey(path), key);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
