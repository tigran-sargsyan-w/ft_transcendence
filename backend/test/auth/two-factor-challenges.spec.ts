import assert from 'node:assert/strict';
import { test } from 'vitest';
import { TwoFactorChallengeStore, TwoFactorChallengeError, TWO_FACTOR_TTL_MS, TWO_FACTOR_LIMIT, TWO_FACTOR_MAX_ATTEMPTS } from '../../src/modules/auth/two-factor/two-factor-challenges.js';

function fixture() {
  let now = 1_000;
  return { store: new TwoFactorChallengeStore(() => now), advance: (ms: number) => { now += ms; } };
}

const rejected = (reason: TwoFactorChallengeError['reason']) =>
  (err: unknown) => err instanceof TwoFactorChallengeError && err.reason === reason;

test('login tokens are opaque, purpose-bound and single-use on success', () => {
  const { store } = fixture();
  const token = store.beginLogin('u1', 'cred-a');
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.throws(() => store.reserveEnrollment(token, 'u1', 's1'), rejected('invalid'));
  assert.throws(() => store.reserveLogin(token + '\n'), rejected('invalid'));
  const attempt = store.reserveLogin(token);
  assert.deepEqual(attempt.challenge, { purpose: 'login', userId: 'u1', credentialId: 'cred-a' });
  attempt.assertActive();
  attempt.finish();
  assert.throws(() => store.reserveLogin(token), rejected('invalid'));
  assert.throws(() => attempt.assertActive(), rejected('invalid'));
});

test('enrollment requires the exact account and initiating session', () => {
  const { store } = fixture();
  const token = store.beginEnrollment('u1', 's1', 'synthetic');
  assert.throws(() => store.reserveLogin(token), rejected('invalid'));
  assert.throws(() => store.reserveEnrollment(token, 'u2', 's1'), rejected('invalid'));
  assert.throws(() => store.reserveEnrollment(token, 'u1', 's2'), rejected('invalid'));
  const attempt = store.reserveEnrollment(token, 'u1', 's1');
  assert.equal(attempt.challenge.secret, 'synthetic');
  attempt.finish();
});

test('concurrent verification and replacement cannot reserve an active challenge', () => {
  const { store } = fixture();
  const token = store.beginLogin('u1', 'cred-a');
  const first = store.reserveLogin(token);
  assert.throws(() => store.reserveLogin(token), rejected('limited'));
  assert.throws(() => store.beginLogin('u1', 'cred-a'), rejected('limited'));
  first.release();
  const second = store.reserveLogin(token);
  assert.throws(() => first.assertActive(), rejected('invalid'));
  first.release();
  assert.throws(() => store.reserveLogin(token), rejected('limited'));
  second.finish();
});

test('attempt budget survives challenge replacement and user revocation', () => {
  const { store, advance } = fixture();
  for (let i = 0; i < TWO_FACTOR_MAX_ATTEMPTS; i++) {
    const token = store.beginLogin('u1', 'cred-a');
    store.reserveLogin(token).release();
    store.revokeUser('u1');
  }
  assert.throws(() => store.beginLogin('u1', 'cred-b'), rejected('limited'));
  const other = store.beginLogin('u2', 'cred-b');
  store.reserveLogin(other).finish();
  advance(TWO_FACTOR_TTL_MS);
  store.reserveLogin(store.beginLogin('u1', 'cred-b')).finish();
});

test('ten unsuccessful attempts exhaust the challenge', () => {
  const { store } = fixture();
  const token = store.beginLogin('u1', 'cred-a');
  for (let i = 0; i < TWO_FACTOR_MAX_ATTEMPTS; i++) store.reserveLogin(token).release();
  assert.throws(() => store.reserveLogin(token), rejected('invalid'));
  assert.throws(() => store.beginLogin('u1', 'cred-a'), rejected('limited'));
});

test('expiry and revocation invalidate reserved attempts', () => {
  const { store, advance } = fixture();
  const old = store.reserveLogin(store.beginLogin('u1', 'cred-a'));
  advance(TWO_FACTOR_TTL_MS);
  assert.throws(() => old.assertActive(), rejected('invalid'));
  const current = store.reserveLogin(store.beginLogin('u1', 'cred-a'));
  old.finish();
  current.assertActive();
  store.revokeUser('u1');
  assert.throws(() => current.assertActive(), rejected('invalid'));
});

test('replacing an idle challenge invalidates the old token', () => {
  const { store } = fixture();
  const old = store.beginLogin('u1', 'cred-a');
  const fresh = store.beginLogin('u1', 'cred-a');
  assert.throws(() => store.reserveLogin(old), rejected('invalid'));
  store.reserveLogin(fresh).finish();
});

test('pending challenge capacity is bounded and reclaimed after expiry', () => {
  const { store, advance } = fixture();
  for (let i = 0; i < TWO_FACTOR_LIMIT; i++) store.beginLogin('u' + i, 'cred-a');
  assert.throws(() => store.beginLogin('other', 'cred-a'), rejected('capacity'));
  advance(TWO_FACTOR_TTL_MS);
  store.reserveLogin(store.beginLogin('other', 'cred-a')).finish();
});

test('account budget capacity fails closed without evicting live limits', () => {
  const { store, advance } = fixture();
  for (let i = 0; i < TWO_FACTOR_LIMIT; i++) {
    const userId = 'u' + i;
    store.reserveLogin(store.beginLogin(userId, 'cred-a')).release();
    store.revokeUser(userId); // Fill the budget map, not the pending challenge map.
  }
  const token = store.beginLogin('other', 'cred-a');
  assert.throws(() => store.reserveLogin(token), rejected('capacity'));
  advance(TWO_FACTOR_TTL_MS);
  store.reserveLogin(store.beginLogin('other', 'cred-a')).finish();
});

test('successful logins and enrollments do not exhaust the account budget', () => {
  const { store } = fixture();
  assert.equal(TWO_FACTOR_MAX_ATTEMPTS, 10);
  for (let i = 0; i < TWO_FACTOR_MAX_ATTEMPTS * 2; i++) {
    const login = store.reserveLogin(store.beginLogin('u1', 'cred-a'));
    login.finish();
    login.release();
    const enrollment = store.reserveEnrollment(store.beginEnrollment('u1', 's1', 'synthetic'), 'u1', 's1');
    enrollment.finish();
    enrollment.release();
  }
});

test('success refunds only its own charge, preserving earlier failed attempts', () => {
  const { store } = fixture();
  for (let i = 0; i < TWO_FACTOR_MAX_ATTEMPTS - 1; i++) {
    store.reserveLogin(store.beginLogin('u1', 'cred-a')).release();
  }
  for (let i = 0; i < 3; i++) {
    const attempt = store.reserveLogin(store.beginLogin('u1', 'cred-a'));
    assert.throws(() => store.beginLogin('u1', 'cred-a'), rejected('limited'));
    attempt.finish();
    attempt.finish();
    attempt.release();
  }
  store.reserveLogin(store.beginLogin('u1', 'cred-a')).release();
  assert.throws(() => store.beginLogin('u1', 'cred-a'), rejected('limited'));
});

test('late success from an expired budget cannot refund a newer budget', () => {
  const { store, advance } = fixture();
  const old = store.reserveLogin(store.beginLogin('u1', 'cred-a'));
  advance(TWO_FACTOR_TTL_MS);
  for (let i = 0; i < TWO_FACTOR_MAX_ATTEMPTS; i++) {
    store.reserveLogin(store.beginLogin('u1', 'cred-a')).release();
  }
  old.finish();
  assert.throws(() => store.beginLogin('u1', 'cred-a'), rejected('limited'));
});

test('successful verification reclaims empty account budget slots', () => {
  const { store } = fixture();
  for (let i = 0; i <= TWO_FACTOR_LIMIT; i++) {
    store.reserveLogin(store.beginLogin('u' + i, 'cred-a')).finish();
  }
});
