import assert from "node:assert/strict";
import { test } from "node:test";
import { loginUser } from "../src/features/auth/api.ts";
import { disableTwoFactor, enableTwoFactor, getTwoFactorStatus, isTwoFactorRequired, regenerateRecoveryCodes,
  setupTwoFactor, validTwoFactorCode, verifyTwoFactor } from "../src/features/auth/two-factor-api.ts";

const user = {
  id: "test-user", email: "test@example.test", displayName: "Test", avatarUrl: null,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z",
};
const recovery = "0123456789abcdef.abcdefghijklmnopqrstuv";

test("login response distinguishes the second factor challenge from a user", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ data: { twoFactorRequired: true } }));
  assert.equal(isTwoFactorRequired(await loginUser({ email: user.email, password: "test-only-password" })), true);
  fetch.mock.mockImplementation(async () => Response.json({ data: user }));
  assert.deepEqual(await loginUser({ email: user.email, password: "test-only-password" }), user);
  assert.equal(isTwoFactorRequired(user), false);
});

test("2FA endpoints use existing cookie authentication and correct JSON contracts", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/disable")) return new Response(null, { status: 204 });
    return Response.json({ data: {} });
  });
  await getTwoFactorStatus();
  await setupTwoFactor("test-only-password");
  await setupTwoFactor();
  await enableTwoFactor("012345");
  await verifyTwoFactor("totp", "012345");
  await verifyTwoFactor("recovery", recovery);
  await disableTwoFactor("recovery", recovery, "test-only-password");
  await regenerateRecoveryCodes("012345");
  assert.deepEqual(calls.map(c => c.url), ["status", "setup", "setup", "enable", "verify", "verify", "disable", "recovery-codes"].map(p => `/api/v1/auth/2fa/${p}`));
  assert.deepEqual(calls.slice(1).map(c => JSON.parse(c.options.body)), [
    { password: "test-only-password" }, {}, { code: "012345" }, { method: "totp", code: "012345" },
    { method: "recovery", code: recovery }, { method: "recovery", code: recovery, password: "test-only-password" }, { code: "012345" },
  ]);
  for (const call of calls) {
    assert.equal(call.options.credentials, "include");
    assert.equal(call.options.cache, "no-store");
  }
  for (const call of calls.slice(1)) {
    assert.equal(call.options.method, "POST");
    assert.equal(call.options.headers.get("Content-Type"), "application/json");
  }
});

test("verification input preserves leading zeroes and distinguishes recovery codes", () => {
  assert.equal(validTwoFactorCode("totp", "012345"), true);
  assert.equal(validTwoFactorCode("recovery", recovery), true);
  for (const input of ["", "12345", "1234567", "abcdef", "123456\n", recovery]) assert.equal(validTwoFactorCode("totp", input), false);
  for (const input of ["", "012345", recovery + "x", recovery.replace(".", "-")]) assert.equal(validTwoFactorCode("recovery", input), false);
});
