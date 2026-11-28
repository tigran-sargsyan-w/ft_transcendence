import test from "node:test";
import assert from "node:assert/strict";
import { applyPresenceChanges, readPresenceChange } from "../src/features/users/presence.ts";

const friend = { id: "relationship", user: { id: "friend", displayName: "Friend", avatarUrl: null }, friendsSince: "2026-11-28", isOnline: false };

test("presence accepts the server envelope and rejects malformed messages", () => {
  assert.deepEqual(readPresenceChange({ event: "presence:changed", payload: { userId: "friend", isOnline: true } }), { userId: "friend", isOnline: true });
  for (const message of [null, {}, { event: "other", payload: { userId: "friend", isOnline: true } }, { event: "presence:changed", payload: { userId: "friend", isOnline: "true" } }]) assert.equal(readPresenceChange(message), null);
});

test("presence events only update accepted friends and never mutate the source snapshot", () => {
  const result = applyPresenceChanges([friend], new Map([["friend", true], ["stranger", true]]));
  assert.equal(result.length, 1);
  assert.equal(result[0].isOnline, true);
  assert.equal(friend.isOnline, false);
  assert.deepEqual(applyPresenceChanges([], new Map([["friend", true]])), []);
});

test("events arriving during a REST snapshot override stale presence in that snapshot", () => {
  const buffered = new Map([["friend", true]]);
  buffered.set("friend", false);
  assert.equal(applyPresenceChanges([{ ...friend, isOnline: true }], buffered)[0].isOnline, false);
});
