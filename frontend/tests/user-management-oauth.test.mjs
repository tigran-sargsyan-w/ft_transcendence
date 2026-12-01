import assert from "node:assert/strict";
import { test } from "node:test";
import { getAuthProviders, getOAuthConnections, linkGithub, unlinkGithub } from "../src/features/auth/auth.ts";
import { isGithubAuthorizationUrl, oauthFeedback } from "../src/features/auth/oauth-ui.ts";

test("OAuth API uses the existing cookie-authenticated API client and JSON password confirmation", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    if (options.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json({ data: { github: true, hasPassword: true, authorizationUrl: "https://github.com/login/oauth/authorize?state=test" } });
  });
  await getAuthProviders();
  await getOAuthConnections();
  await linkGithub("synthetic-password");
  await unlinkGithub("synthetic-password");
  assert.deepEqual(calls.map(c => c.url), [
    "/api/v1/auth/providers", "/api/v1/auth/oauth/connections",
    "/api/v1/auth/oauth/github/link", "/api/v1/auth/oauth/github/link",
  ]);
  assert.equal(calls[2].options.method, "POST");
  assert.equal(calls[3].options.method, "DELETE");
  for (const call of calls) assert.equal(call.options.credentials, "include");
  for (const call of calls.slice(2)) {
    assert.equal(call.options.headers.get("Content-Type"), "application/json");
    assert.deepEqual(JSON.parse(call.options.body), { password: "synthetic-password" });
  }
});

test("only fixed HTTPS GitHub authorization URLs can be followed", () => {
  assert.equal(isGithubAuthorizationUrl("https://github.com/login/oauth/authorize?state=test"), true);
  for (const input of [
    "https://github.com.evil.test/login/oauth/authorize",
    "http://github.com/login/oauth/authorize",
    "https://github.com/other",
    "https://user@github.com/login/oauth/authorize",
    "https://github.com/login/oauth/authorize#fragment",
    "/login/oauth/authorize", "javascript:alert(1)", null,
  ]) assert.equal(isGithubAuthorizationUrl(input), false);
});

test("OAuth callback feedback is limited to fixed local outcomes", () => {
  for (const value of ["linked", "cancelled", "failed"]) assert.equal(typeof oauthFeedback(value), "string");
  for (const value of ["provider-error-description", "<script>", null]) assert.equal(oauthFeedback(value), null);
});
