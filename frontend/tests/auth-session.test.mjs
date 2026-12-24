import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSession } from "../src/features/auth/api.ts";

const user = {
  id: "user-1", email: "alice@example.com", displayName: "Alice", avatarUrl: null,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z",
};

function stubFetch(t, response) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return response();
  });
  return calls;
}

test("startup check asks the anonymous-safe session route with the cookie", async (t) => {
  const calls = stubFetch(t, () => Response.json({ data: { user } }));
  assert.deepEqual(await checkSession(), { status: "authenticated", user });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/v1/auth/session");
  assert.equal(calls[0].options.credentials, "include");
});

test("no session user is an anonymous visitor, not an error", async (t) => {
  stubFetch(t, () => Response.json({ data: { user: null } }));
  assert.deepEqual(await checkSession(), { status: "anonymous" });
});

test("a server error or an unreachable backend is not mistaken for a logout", async (t) => {
  stubFetch(t, () => Response.json({ error: { code: "INTERNAL_SERVER_ERROR", message: "x" } }, { status: 500 }));
  assert.deepEqual(await checkSession(), { status: "unavailable" });

  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("Failed to fetch"); });
  assert.deepEqual(await checkSession(), { status: "unavailable" });
});

test("concurrent checks share one request, a later check sends a new one", async (t) => {
  let release;
  const calls = stubFetch(t, () => new Promise((resolve) => {
    release = () => resolve(Response.json({ data: { user: null } }));
  }));
  // React StrictMode runs the startup effect twice in development.
  const first = checkSession();
  const second = checkSession();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1);
  release();
  assert.deepEqual(await first, { status: "anonymous" });
  assert.deepEqual(await second, { status: "anonymous" });

  const retry = checkSession();
  await new Promise((resolve) => setImmediate(resolve));
  release();
  await retry;
  assert.equal(calls.length, 2);
});

test("only an explicit null user denotes an anonymous session", async (t) => {
  const cases = [null, {}, [], { user: false }, { user: {} }, { user: "unknown" }];
  for (const data of cases) {
    stubFetch(t, () => Response.json({ data }));
    assert.deepEqual(await checkSession(), { status: "unavailable" });
    t.mock.restoreAll();
  }
});

test("incomplete or mistyped user records are unavailable and can be retried", async (t) => {
  let current;
  stubFetch(t, () => Response.json({ data: { user: current } }));
  for (const invalid of [
    { id: " " }, { email: 123 }, { displayName: null }, { avatarUrl: 1 },
    { createdAt: undefined }, { updatedAt: "invalid date" },
  ]) {
    current = { ...user, ...invalid };
    assert.deepEqual(await checkSession(), { status: "unavailable" });
  }
  current = { ...user, avatarUrl: "/api/v1/users/user-1/avatar" };
  assert.deepEqual(await checkSession(), { status: "authenticated", user: current });
});

test("a session timeout releases the shared request and a retry can succeed", async (t) => {
  const controller = new AbortController();
  const timeout = t.mock.method(AbortSignal, "timeout", () => controller.signal);
  const fetch = t.mock.method(globalThis, "fetch", (_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }));
  const first = checkSession();
  const second = checkSession();
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(timeout.mock.calls[0].arguments[0], 15_000);
  controller.abort(new DOMException("Timed out", "TimeoutError"));
  assert.deepEqual(await first, { status: "unavailable" });
  assert.deepEqual(await second, { status: "unavailable" });
  timeout.mock.restore();
  fetch.mock.mockImplementation(async () => Response.json({ data: { user } }));
  assert.deepEqual(await checkSession(), { status: "authenticated", user });
  assert.equal(fetch.mock.callCount(), 2);
});
