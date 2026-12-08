import test from "node:test";
import assert from "node:assert/strict";
import { createIncidentListController } from "../src/features/incidents/list-state.ts";
import { ApiError } from "../src/services/api.ts";

const incident = {
  id: "aaaaaaaa-1111-4111-8111-111111111111", title: "Database unavailable",
  severity: "sev1", status: "open", environmentId: "env-dev",
  startedAt: "2026-12-08T12:00:00.000Z", resolvedAt: null,
  commander: { id: "bbbbbbbb-1111-4111-8111-111111111111", displayName: "Commander", avatarUrl: null },
  seedNodeIds: ["svc:database"],
};

function setup() {
  const requests = [];
  const states = [];
  const errors = [];
  const controller = createIncidentListController(
    (signal) => new Promise((resolve, reject) => requests.push({ signal, resolve, reject })),
    (state) => states.push(state), (error) => errors.push(error),
  );
  return { ...controller, requests, states, errors, current: () => states.at(-1) };
}

test("distinguishes initial loading from an authoritative empty list", async () => {
  const list = setup();
  const done = list.refresh();
  assert.deepEqual(list.current(), { phase: "loading", incidents: null, error: null });
  list.requests[0].resolve([]);
  await done;
  assert.deepEqual(list.current(), { phase: "ready", incidents: [], error: null });
  assert.deepEqual(list.errors, []);
});

test("refresh preserves last known data until the new list is received", async () => {
  const list = setup();
  const first = list.refresh();
  list.requests[0].resolve([incident]);
  await first;
  const second = list.refresh();
  assert.deepEqual(list.current(), { phase: "refreshing", incidents: [incident], error: null });
  list.requests[1].resolve([]);
  await second;
  assert.deepEqual(list.current(), { phase: "ready", incidents: [], error: null });
});

test("initial failure is not an empty list and a retry recovers", async () => {
  const list = setup();
  const first = list.refresh();
  const failure = new ApiError("NETWORK_ERROR", "Cannot reach the backend", 0);
  list.requests[0].reject(failure);
  await first;
  assert.deepEqual(list.current(), { phase: "error", incidents: null, error: failure.message });
  assert.deepEqual(list.errors, [failure]);
  const retry = list.refresh();
  assert.deepEqual(list.current(), { phase: "loading", incidents: null, error: null });
  list.requests[1].resolve([incident]);
  await retry;
  assert.deepEqual(list.current(), { phase: "ready", incidents: [incident], error: null });
});

test("refresh failure preserves last known data with explicit error state", async () => {
  const list = setup();
  const first = list.refresh();
  list.requests[0].resolve([incident]);
  await first;
  const second = list.refresh();
  const failure = new ApiError("UNAUTHORIZED", "Session expired", 401);
  list.requests[1].reject(failure);
  await second;
  assert.deepEqual(list.current(), { phase: "error", incidents: [incident], error: failure.message });
  assert.deepEqual(list.errors, [failure]);
});

test("a superseded request cannot overwrite a more recent response", async () => {
  const list = setup();
  const first = list.refresh();
  const second = list.refresh();
  assert.equal(list.requests[0].signal.aborted, true);
  list.requests[1].resolve([incident]);
  await second;
  list.requests[0].resolve([]);
  await first;
  assert.deepEqual(list.current(), { phase: "ready", incidents: [incident], error: null });
});

test("a superseded unauthorized response cannot invalidate the active session", async () => {
  const list = setup();
  const first = list.refresh();
  const second = list.refresh();
  list.requests[0].reject(new ApiError("UNAUTHORIZED", "Expired", 401));
  await first;
  assert.deepEqual(list.errors, []);
  assert.equal(list.current().phase, "loading");
  list.requests[1].resolve([]);
  await second;
  assert.equal(list.current().phase, "ready");
});

test("disposal aborts requests, prevents late updates and blocks future refreshes", async () => {
  const list = setup();
  const done = list.refresh();
  list.dispose();
  assert.equal(list.requests[0].signal.aborted, true);
  list.requests[0].reject(new ApiError("UNAUTHORIZED", "Expired", 401));
  await done;
  await list.refresh();
  assert.equal(list.states.length, 1);
  assert.equal(list.requests.length, 1);
  assert.deepEqual(list.errors, []);
});
