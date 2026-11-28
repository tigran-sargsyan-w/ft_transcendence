import { test } from "node:test";
import assert from "node:assert/strict";
import { createMockUserManagementState } from "../src/features/users/mockUsers.ts";
import {
  getRelationshipStatus,
  searchUsers,
  userManagementReducer as reduce,
} from "../src/features/users/state.ts";

const at = "2026-11-28T12:00:00.000Z";
const fresh = () => createMockUserManagementState("current-user");

test("fixtures contain distinct relationship states and exclude current user", () => {
  const state = fresh();
  assert.equal(state.friends.length, 3);
  assert.equal(state.friends.filter((friend) => friend.isOnline).length, 2);
  assert.equal(getRelationshipStatus(state, state.users[0].id), "friends");
  assert.equal(getRelationshipStatus(state, state.users[3].id), "incoming");
  assert.equal(getRelationshipStatus(state, state.users[4].id), "outgoing");
  assert.equal(getRelationshipStatus(state, state.users[5].id), "none");
  for (const user of state.users) {
    const other = createMockUserManagementState(user.id);
    assert.ok(!other.users.some(({ id }) => id === user.id));
    assert.equal(getRelationshipStatus(other, user.id), "none");
  }
});

test("search trims, ignores case and enforces query length and result limit", () => {
  const { users } = fresh();
  assert.equal(searchUsers(users, "  eMMa ")[0].displayName, "Emma Laurent");
  assert.deepEqual(searchUsers(users, "a"), []);
  assert.deepEqual(searchUsers(users, "a".repeat(65)), []);
  assert.deepEqual(searchUsers(users, "no-such-user"), []);
  assert.equal(searchUsers(Array.from({ length: 25 }, (_, i) => ({
    id: String(i), displayName: `Example ${i}`, avatarUrl: null,
  })), "example").length, 20);
});

test("send creates one outgoing request; duplicate, unknown and existing relations are ignored", () => {
  const state = fresh();
  const userId = state.users[5].id;
  const action = { type: "send", userId, id: "new-request", at };
  const next = reduce(state, action);
  assert.equal(next.requests.outgoing.length, 2);
  assert.equal(getRelationshipStatus(next, userId), "outgoing");
  assert.equal(next.friends.length, 3);
  assert.equal(reduce(next, action), next);
  for (const id of [state.users[0].id, state.users[3].id, state.users[4].id, "unknown", "current-user"]) {
    assert.equal(reduce(state, { ...action, userId: id }), state);
  }
  assert.equal(state.requests.outgoing.length, 1);
});

test("accept uses incoming request id and creates a friendship only once", () => {
  const state = fresh();
  const request = state.requests.incoming[0];
  const action = { type: "accept", requestId: request.id, id: "friendship", at };
  const next = reduce(state, action);
  assert.equal(next.requests.incoming.length, 0);
  assert.equal(next.friends.length, 4);
  assert.equal(getRelationshipStatus(next, request.user.id), "friends");
  assert.deepEqual(next.friends.at(-1), {
    id: "friendship", user: request.user, friendsSince: at, isOnline: false,
  });
  assert.equal(reduce(next, action), next);
  assert.equal(reduce(state, { ...action, requestId: state.requests.outgoing[0].id }), state);
});

test("decline and cancel affect only requests in the matching direction", () => {
  const state = fresh();
  const incoming = state.requests.incoming[0];
  const outgoing = state.requests.outgoing[0];
  assert.equal(reduce(state, { type: "decline", requestId: outgoing.id }), state);
  assert.equal(reduce(state, { type: "cancel", requestId: incoming.id }), state);
  const declined = reduce(state, { type: "decline", requestId: incoming.id });
  assert.equal(getRelationshipStatus(declined, incoming.user.id), "none");
  const cancelled = reduce(declined, { type: "cancel", requestId: outgoing.id });
  assert.equal(getRelationshipStatus(cancelled, outgoing.user.id), "none");
  assert.equal(cancelled.friends.length, state.friends.length);
});

test("remove uses user id, preserves unrelated relationships and permits a new request", () => {
  const state = fresh();
  const friend = state.friends[0];
  assert.equal(reduce(state, { type: "remove", userId: friend.id }), state);
  const next = reduce(state, { type: "remove", userId: friend.user.id });
  assert.equal(next.friends.length, 2);
  assert.equal(next.requests, state.requests);
  assert.equal(getRelationshipStatus(next, friend.user.id), "none");
  const sent = reduce(next, { type: "send", userId: friend.user.id, id: "new", at });
  assert.equal(getRelationshipStatus(sent, friend.user.id), "outgoing");
});

test("fresh fixtures do not share mutable user objects or relationship arrays", () => {
  const first = fresh();
  const second = fresh();
  assert.notEqual(first.users, second.users);
  assert.notEqual(first.users[0], second.users[0]);
  assert.notEqual(first.requests, second.requests);
  assert.notEqual(first.friends, second.friends);
});
