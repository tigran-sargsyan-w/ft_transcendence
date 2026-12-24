import assert from 'node:assert/strict';
import { test } from 'vitest';
import { newRecoveryCodes, parseRecoveryCode, RECOVERY_CODE_COUNT, verifyRecoverySecret } from '../../src/modules/auth/two-factor/two-factor-recovery.js';

test('eight distinct codes have indexed Argon2id verifiers, not plaintext', async () => {
  const { codes, verifiers } = await newRecoveryCodes();
  assert.equal(codes.length, RECOVERY_CODE_COUNT);
  assert.equal(new Set(codes).size, RECOVERY_CODE_COUNT);
  assert.equal(new Set(verifiers.map(v => v.selector)).size, RECOVERY_CODE_COUNT);
  for (const code of codes) {
    const parsed = parseRecoveryCode(code);
    assert.ok(parsed);
    const verifier = verifiers.find(v => v.selector === parsed.selector);
    assert.ok(verifier);
    assert.match(verifier.codeHash, /^\$argon2id\$/);
    assert.ok(await verifyRecoverySecret(verifier.codeHash, parsed.secret));
    assert.ok(!await verifyRecoverySecret(verifier.codeHash, 'wrong-private-code'));
    assert.ok(!verifier.codeHash.includes(parsed.secret));
  }
}, 30_000);

test('reject malformed or noncanonical recovery codes', () => {
  for (const invalid of [null, 'short', '0123456789abcdef.' + 'A'.repeat(22) + '\n', '0123456789abcdef.' + 'A'.repeat(21) + 'B']) {
    assert.equal(parseRecoveryCode(invalid), null);
  }
});
