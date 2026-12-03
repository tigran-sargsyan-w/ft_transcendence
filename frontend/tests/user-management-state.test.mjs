import test from "node:test";
import assert from "node:assert/strict";
import { getRelationshipStatus } from "../src/features/users/state.ts";
import { avatarSource } from "../src/features/users/avatar.ts";

const user = (id) => ({ id, displayName: id, avatarUrl: null });
const request = (id, direction) => ({ id: `request-${id}`, user: user(id), status: "pending", direction, createdAt: "2026-11-28" });
const state = { friends: [{ id: "friendship-a", user: user("a"), friendsSince: "2026-11-28", isOnline: true }], requests: { incoming: [request("b", "incoming")], outgoing: [request("c", "outgoing")] } };

test("relationship status is derived from server lists by user ID, not request ID", () => {
  assert.equal(getRelationshipStatus(state, "a"), "friends");
  assert.equal(getRelationshipStatus(state, "b"), "incoming");
  assert.equal(getRelationshipStatus(state, "c"), "outgoing");
  assert.equal(getRelationshipStatus(state, "request-b"), "none");
  assert.equal(getRelationshipStatus(state, "missing"), "none");
});

test("avatar source versions the stored own avatar but preserves previews and fallback", () => {
  const avatarUrl = "/api/v1/users/a/avatar";
  assert.notEqual(avatarSource({ avatarUrl, updatedAt: "first" }), avatarSource({ avatarUrl, updatedAt: "second" }));
  assert.equal(avatarSource({ avatarUrl }), avatarUrl);
  assert.equal(avatarSource({ avatarUrl: null }), undefined);
  assert.equal(avatarSource({ avatarUrl: "data:image/png;base64,AAA", updatedAt: "first" }), "data:image/png;base64,AAA");
});
