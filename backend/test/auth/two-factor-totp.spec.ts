import assert from 'node:assert/strict';
import { generate } from 'otplib';
import { test } from 'vitest';
import { matchedTotpStep, newTotpEnrollment } from '../../src/modules/auth/two-factor/two-factor-totp.js';

test('enrollment creates unique compatible secrets and a local provisioning URI', () => {
  const a = newTotpEnrollment('synthetic@example.invalid');
  const b = newTotpEnrollment('synthetic@example.invalid');
  assert.match(a.secret, /^[A-Z2-7]{32}$/);
  assert.notEqual(a.secret, b.secret);
  const uri = new URL(a.uri);
  assert.equal(uri.protocol, 'otpauth:');
  assert.equal(uri.hostname, 'totp');
  assert.equal(uri.searchParams.get('secret'), a.secret);
  assert.equal(uri.searchParams.get('issuer'), 'ft_transcendence');
});

test('verification returns a real matched counter; invalid input is refused', async () => {
  const { secret } = newTotpEnrollment('synthetic@example.invalid');
  const epoch = Math.floor(Date.now() / 1000);
  const code = await generate({ secret, epoch, digits: 6, period: 30, algorithm: 'sha1' });
  assert.equal(await matchedTotpStep(secret, code, epoch), Math.floor(epoch / 30));
  for (const invalid of [null, 123456, '12345', '123456\n', 'abcdef']) {
    assert.equal(await matchedTotpStep(secret, invalid), null);
  }
});

test('RFC 6238 SHA-1 vector and a bounded one-step tolerance', async () => {
  // RFC 6238 test secret: ASCII 12345678901234567890, encoded as Base32.
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(await matchedTotpStep(secret, '287082', 59), 1);
  assert.equal(await matchedTotpStep(secret, '287082', 60), 1);
  assert.equal(await matchedTotpStep(secret, '287082', 90), null);
});
