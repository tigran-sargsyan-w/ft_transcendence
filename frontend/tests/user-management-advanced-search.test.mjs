import assert from "node:assert/strict";
import { test } from "node:test";
import { searchAdvancedUsers } from "../src/features/users/api.ts";
import {
  advancedSearchKey,
  changeSearchCriteria,
  DEFAULT_SEARCH,
  MAX_SEARCH_PAGE,
  relationshipRevision,
  searchPageInfo,
  validSearchText,
} from "../src/features/users/search.ts";

const user = (id) => ({ id, displayName: id, avatarUrl: null });
const response = (page, limit, total, ids = []) => ({
  items: ids.map(user),
  pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
});

test("advanced search allows an empty query and validates trimmed Unicode text", () => {
  for (const value of ["", "  ", "ab", "  Élodie ", "😀😀", "x".repeat(64), "100%_\\"]) {
    assert.equal(validSearchText(value), true, JSON.stringify(value));
  }
  for (const value of ["a", " 😀 ", "x".repeat(65), "ab\0c"]) {
    assert.equal(validSearchText(value), false, JSON.stringify(value));
    assert.equal(advancedSearchKey({ ...DEFAULT_SEARCH, search: value }), "");
  }
});

test("criteria changes always reset the page and preserve other filters", () => {
  const criteria = { ...DEFAULT_SEARCH, search: "Alice", relationship: "friends", sort: "newest", page: 4, limit: 5 };
  for (const change of [{ search: "Bob" }, { relationship: "none" }, { sort: "oldest" }, { limit: 20 }]) {
    assert.deepEqual(changeSearchCriteria(criteria, change), { ...criteria, ...change, page: 1 });
  }
  assert.equal(criteria.page, 4);
  assert.deepEqual(DEFAULT_SEARCH, { search: "", relationship: "all", sort: "name_asc", page: 1, limit: 10 });
});

test("the complete query key distinguishes page, filter, order and limit", () => {
  const criteria = { ...DEFAULT_SEARCH, search: "  A&B + %_\\  " };
  const key = advancedSearchKey(criteria);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(key)), {
    search: "A&B + %_\\", relationship: "all", sort: "name_asc", page: "1", limit: "10",
  });
  assert.notEqual(key, advancedSearchKey({ ...criteria, page: 2 }));
  assert.notEqual(key, advancedSearchKey({ ...criteria, relationship: "friends" }));
  assert.notEqual(key, advancedSearchKey({ ...criteria, sort: "name_desc" }));
  assert.notEqual(key, advancedSearchKey({ ...criteria, limit: 5 }));
  assert.equal(advancedSearchKey({ ...DEFAULT_SEARCH, search: " " }), advancedSearchKey(DEFAULT_SEARCH));
});

test("advanced API forwards every criterion, cookie credentials and abort signal", async (t) => {
  const data = response(2, 5, 6, ["last"]);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return Response.json({ data });
  });
  const criteria = { ...DEFAULT_SEARCH, search: "A&B", relationship: "incoming", sort: "oldest", page: 2, limit: 5 };
  const { signal } = new AbortController();
  assert.deepEqual(await searchAdvancedUsers(advancedSearchKey(criteria), signal), data);
  const url = new URL(calls[0].url, "https://localhost:8443");
  assert.equal(url.pathname, "/api/v1/users/search");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    search: "A&B", relationship: "incoming", sort: "oldest", page: "2", limit: "5",
  });
  assert.equal(calls[0].options.signal, signal);
  assert.equal(calls[0].options.credentials, "include");
});

test("advanced API propagates structured errors and aborts", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: "VALIDATION_ERROR", message: "Invalid page" } }, { status: 400 }));
  await assert.rejects(searchAdvancedUsers(advancedSearchKey(DEFAULT_SEARCH)), { status: 400, code: "VALIDATION_ERROR" });
  const controller = new AbortController();
  controller.abort();
  t.mock.method(globalThis, "fetch", async () => { throw controller.signal.reason; });
  await assert.rejects(searchAdvancedUsers(advancedSearchKey(DEFAULT_SEARCH), controller.signal), { name: "AbortError" });
});

test("relationship refresh key ignores presence and ordering, not membership changes", () => {
  const friend = (id, online) => ({ id: "friend-" + id, user: user(id), isOnline: online, friendsSince: "" });
  const pending = (id, direction) => ({ id: "request-" + id, user: user(id), status: "pending", direction, createdAt: "" });
  const before = {
    friends: [friend("a", true), friend("b", false)],
    requests: { incoming: [pending("c", "incoming")], outgoing: [pending("d", "outgoing")] },
  };
  const presenceOnly = { ...before, friends: [friend("b", true), friend("a", false)] };
  assert.equal(relationshipRevision(before), relationshipRevision(presenceOnly));
  const accepted = { friends: [...before.friends, friend("c", true)], requests: { ...before.requests, incoming: [] } };
  assert.notEqual(relationshipRevision(before), relationshipRevision(accepted));
  const canceled = { ...before, requests: { ...before.requests, outgoing: [] } };
  assert.notEqual(relationshipRevision(before), relationshipRevision(canceled));
  const removed = { ...before, friends: [before.friends[0]] };
  assert.notEqual(relationshipRevision(before), relationshipRevision(removed));
  assert.notEqual(relationshipRevision(before), relationshipRevision({
    ...before, requests: { incoming: before.requests.outgoing, outgoing: before.requests.incoming },
  }));
});

test("pagination displays accurate ranges including a short last page", () => {
  assert.deepEqual(searchPageInfo(response(2, 5, 7, ["f", "g"])), {
    lastPage: 2, outOfRange: false, capped: false, first: 6, last: 7, total: 7,
  });
  assert.deepEqual(searchPageInfo(response(1, 10, 0)), {
    lastPage: 1, outOfRange: false, capped: false, first: 0, last: 0, total: 0,
  });
});

test("pagination handles shrinking data and the server's maximum page", () => {
  assert.deepEqual(searchPageInfo(response(3, 5, 4)), {
    lastPage: 1, outOfRange: true, capped: false, first: 0, last: 0, total: 4,
  });
  assert.equal(searchPageInfo(response(2, 5, 0)).outOfRange, true);
  const capped = searchPageInfo(response(MAX_SEARCH_PAGE, 5, 5005, ["a", "b", "c", "d", "e"]));
  assert.equal(capped.lastPage, MAX_SEARCH_PAGE);
  assert.equal(capped.capped, true);
  assert.equal(capped.last, 5000);
});
