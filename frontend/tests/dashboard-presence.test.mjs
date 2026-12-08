import test from "node:test";
import assert from "node:assert/strict";
import { dashboardPresenceView } from "../src/features/dashboard/presence-state.ts";

const friend = (id, isOnline) => ({ id: `friend-${id}`, user: { id, displayName: id, avatarUrl: null }, friendsSince: "2026-12-08T12:00:00Z", isOnline });
const view = (changes = {}) => dashboardPresenceView({ friends: [friend("a", true), friend("b", false)], loading: false, error: null, presenceReady: true, ...changes });

test("counts only accepted friends and lists only online users", () => {
  const result = view();
  assert.equal(result.onlineCount, 1);
  assert.equal(result.total, 2);
  assert.deepEqual(result.online.map((f) => f.user.id), ["a"]);
  assert.equal(result.notice, null);
});

test("live presence changes update derived count without mutating friends", () => {
  const friends = [friend("a", true), friend("b", true)];
  const before = structuredClone(friends);
  assert.equal(view({ friends }).onlineCount, 2);
  assert.deepEqual(friends, before);
  assert.equal(view({ friends: [friend("a", false), friend("b", false)] }).onlineCount, 0);
});

test("initial loading is not an authoritative empty friends list", () => {
  const result = view({ friends: [], loading: true, presenceReady: false });
  assert.equal(result.onlineCount, null);
  assert.equal(result.total, null);
  assert.match(result.notice, /Loading/);
});

test("empty synchronized friends list and no online friends are distinct valid zeroes", () => {
  const empty = view({ friends: [] });
  assert.equal(empty.onlineCount, 0);
  assert.equal(empty.total, 0);
  assert.match(empty.notice, /don't have any friends/);
  const offline = view({ friends: [friend("a", false)] });
  assert.equal(offline.onlineCount, 0);
  assert.equal(offline.total, 1);
  assert.match(offline.notice, /No friends online/);
});

test("disconnect hides online claims until the shared presence snapshot is synchronized", () => {
  const result = view({ presenceReady: false });
  assert.equal(result.onlineCount, null);
  assert.equal(result.total, 2);
  assert.deepEqual(result.online, []);
  assert.match(result.notice, /presence unavailable/);
});

test("failed relationship refresh hides stale population and presence counts", () => {
  const result = view({ error: "Network error", presenceReady: false });
  assert.equal(result.onlineCount, null);
  assert.equal(result.total, null);
  assert.deepEqual(result.online, []);
  assert.match(result.notice, /Network error/);
});
