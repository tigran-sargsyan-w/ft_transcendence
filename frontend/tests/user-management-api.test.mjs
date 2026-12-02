import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, api } from "../src/services/api.ts";
import * as users from "../src/features/users/api.ts";

function stubFetch(t, response) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return response();
  });
  return calls;
}

const json = (data, status = 200) => Response.json({ data }, { status });
const user = { id: "user-1", displayName: "Alice", avatarUrl: null };

test("API preserves headers, cookie credentials and JSON response data", async (t) => {
  const calls = stubFetch(t, () => json(user));
  const result = await api("/users/me", {
    method: "PATCH",
    headers: new Headers({ Accept: "application/json" }),
    body: JSON.stringify({ displayName: "Alice" }),
  });
  assert.deepEqual(result, user);
  assert.equal(calls[0].url, "/api/v1/users/me");
  assert.equal(calls[0].options.credentials, "include");
  assert.equal(calls[0].options.headers.get("Content-Type"), "application/json");
  assert.equal(calls[0].options.headers.get("Accept"), "application/json");
});

test("avatar upload uses the file field and lets the browser set the boundary", async (t) => {
  const calls = stubFetch(t, () => json(user, 201));
  const file = new File(["test"], "avatar.png", { type: "image/png" });
  assert.deepEqual(await users.uploadAvatar(file), user);
  const { url, options } = calls[0];
  assert.equal(url, "/api/v1/users/me/avatar");
  assert.equal(options.method, "POST");
  assert.equal(options.credentials, "include");
  assert.equal(options.headers.has("Content-Type"), false);
  assert.deepEqual([...options.body.keys()], ["file"]);
  assert.equal(options.body.get("file").name, file.name);
  assert.equal(await options.body.get("file").text(), "test");
  const request = new Request("https://localhost:8443" + url, options);
  assert.match(request.headers.get("Content-Type"), /^multipart\/form-data; boundary=/);
});

test("204 responses need no JSON; avatar and friendship deletes use correct IDs", async (t) => {
  const calls = stubFetch(t, () => new Response(null, { status: 204 }));
  assert.equal(await users.deleteAvatar(), undefined);
  await users.deleteFriendRequest("request-1");
  await users.removeFriend("user-2");
  assert.deepEqual(calls.map(({ url, options }) => [url, options.method]), [
    ["/api/v1/users/me/avatar", "DELETE"],
    ["/api/v1/users/me/friend-requests/request-1", "DELETE"],
    ["/api/v1/users/me/friends/user-2", "DELETE"],
  ]);
});

test("profile, search and friend reads use encoded paths, query and cancellation signal", async (t) => {
  const calls = stubFetch(t, () => json([]));
  const { signal } = new AbortController();
  await users.getUserProfile("user/2", signal);
  await users.searchUsers(" A&B + ", signal);
  await users.getFriends(signal);
  await users.getFriendRequests(signal);
  assert.equal(calls[0].url, "/api/v1/users/user%2F2");
  const url = new URL(calls[1].url, "https://localhost:8443");
  assert.equal(url.pathname, "/api/v1/users");
  assert.equal(url.searchParams.get("search"), "A&B +");
  assert.equal(url.searchParams.get("limit"), "20");
  assert.equal(calls[2].url, "/api/v1/users/me/friends");
  assert.equal(calls[3].url, "/api/v1/users/me/friend-requests");
  for (const { options } of calls) {
    assert.equal(options.signal, signal);
    assert.equal(options.headers.has("Content-Type"), false);
  }
});

test("profile and friend mutations use the documented method and payload", async (t) => {
  const calls = stubFetch(t, () => json(user));
  await users.updateProfile(" Alice ");
  await users.sendFriendRequest("user-2");
  await users.acceptFriendRequest("request-1");
  assert.deepEqual(calls.map(({ url, options }) => [url, options.method, options.body]), [
    ["/api/v1/users/me", "PATCH", '{"displayName":"Alice"}'],
    ["/api/v1/users/me/friend-requests", "POST", '{"targetUserId":"user-2"}'],
    ["/api/v1/users/me/friend-requests/request-1/accept", "POST", undefined],
  ]);
});

test("API retains structured HTTP errors and handles HTML gateway errors", async (t) => {
  let response = Response.json({ error: { code: "FRIENDSHIP_ALREADY_EXISTS", message: "Already exists" } }, { status: 409 });
  stubFetch(t, () => response);
  await assert.rejects(api("/users"), { name: "ApiError", code: "FRIENDSHIP_ALREADY_EXISTS", status: 409 });
  response = new Response("<html>Request too large</html>", { status: 413 });
  await assert.rejects(api("/users/me/avatar"), { name: "ApiError", status: 413, message: "Request failed (413)" });
  for (const status of [400, 401, 404, 429]) {
    response = Response.json({ error: { code: "TEST", message: "Failure" } }, { status });
    await assert.rejects(api("/users"), { name: "ApiError", code: "TEST", status });
  }
});

test("unexpected success envelopes produce a controlled API error", async (t) => {
  let response = new Response("not JSON", { status: 200 });
  stubFetch(t, () => response);
  await assert.rejects(api("/users"), { name: "ApiError", code: "INVALID_RESPONSE", status: 200 });
  response = Response.json({ unexpected: true });
  await assert.rejects(api("/users"), { code: "INVALID_RESPONSE" });
});

test("network failures are distinct from intentionally aborted requests", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("network failure"); });
  await assert.rejects(api("/users"), (error) => error instanceof ApiError && error.code === "NETWORK_ERROR" && error.status === 0);
  const controller = new AbortController();
  controller.abort();
  t.mock.method(globalThis, "fetch", async () => { throw controller.signal.reason; });
  await assert.rejects(users.searchUsers("Alice", controller.signal), { name: "AbortError" });
});
