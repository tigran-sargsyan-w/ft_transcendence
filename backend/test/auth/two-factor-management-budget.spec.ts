import { TwoFactorChallengeStore, TWO_FACTOR_TTL_MS } from '../../src/modules/auth/two-factor-challenges.js';

it('bounds settings operations per account across repeated setup or credential changes', () => {
  let now = 0;
  const store = new TwoFactorChallengeStore(() => now);
  for (let i = 0; i < 5; i++) store.chargeManagementAttempt('u1');
  expect(() => store.chargeManagementAttempt('u1')).toThrow();
  store.revokeUser('u1');
  expect(() => store.chargeManagementAttempt('u1')).toThrow();
  expect(() => store.chargeManagementAttempt('u2')).not.toThrow();
  now += TWO_FACTOR_TTL_MS;
  expect(() => store.chargeManagementAttempt('u1')).not.toThrow();
});
