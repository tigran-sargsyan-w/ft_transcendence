import assert from "node:assert/strict";
import { test } from "node:test";
import { loginUser, logoutUser, registerAndLogin } from "../src/features/auth/api.ts";

const input = { email: "alice@example.test", password: "example-only", displayName: "Alice" };
const user = {
  id: "alice", email: input.email, displayName: input.displayName, avatarUrl: null,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z",
};

test("a rejected registration propagates the API error and never attempts login", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: "EMAIL_ALREADY_EXISTS" } }, { status: 409 }));
  await assert.rejects(registerAndLogin(input), { code: "EMAIL_ALREADY_EXISTS" });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[0], "/api/v1/auth/register");
});

test("successful registration keeps login and two-factor challenge results distinct", async t => {
  const fetch = t.mock.method(globalThis, "fetch");
  for (const result of [user, { twoFactorRequired: true }]) {
    const calls = [];
    fetch.mock.mockImplementation(async (url, options) => {
      calls.push([url, JSON.parse(options.body)]);
      return Response.json({ data: calls.length === 1 ? user : result });
    });
    assert.deepEqual(await registerAndLogin(input), result);
    assert.deepEqual(calls, [
      ["/api/v1/auth/register", input],
      ["/api/v1/auth/login", { email: input.email, password: input.password }],
    ]);
  }
});

test("after creation, a failed sign-in allows manual login without registering again", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ data: user }));
  fetch.mock.mockImplementationOnce(async () => Response.json({ data: user }, { status: 201 }), 0);
  fetch.mock.mockImplementationOnce(async () => { throw new TypeError("offline"); }, 1);
  assert.equal(await registerAndLogin(input), null);
  assert.deepEqual(await loginUser({ email: input.email, password: input.password }), user);
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), [
    "/api/v1/auth/register", "/api/v1/auth/login", "/api/v1/auth/login",
  ]);
});

test("invalid login payloads cannot establish a session", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: {} }));
  await assert.rejects(loginUser({ email: input.email, password: input.password }), { code: "INVALID_RESPONSE" });
});

test("logout can be retried after failure and accepts an already expired session", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await assert.rejects(logoutUser(), { status: 503 });
  fetch.mock.mockImplementation(async () => new Response(null, { status: 204 }));
  await logoutUser();
  fetch.mock.mockImplementation(async () => new Response(null, { status: 401 }));
  await logoutUser();
  assert.equal(fetch.mock.callCount(), 3);
  for (const { arguments: [url, options] } of fetch.mock.calls) {
    assert.equal(url, "/api/v1/auth/logout");
    assert.equal(options.method, "POST");
    assert.ok(options.signal instanceof AbortSignal);
  }
});
