import test from "node:test";
import assert from "node:assert/strict";
import { createIncidentRoomController } from "../src/features/incidents/room-state.ts";
import { ApiError } from "../src/services/api.ts";

const id = "aaaaaaaa-1111-4111-8111-111111111111";
const at = "2026-12-08T12:00:00.000Z";
const commander = { id: "bbbbbbbb-1111-4111-8111-111111111111", displayName: "Commander", avatarUrl: null };
const incident = (version = 1) => ({
  id, version, title: "Database unavailable", severity: "sev1", status: "open",
  environmentId: "env-dev", startedAt: at, resolvedAt: null, commander,
  seedNodeIds: ["svc:database"], participants: [], runbook: [],
  statusHistory: [{ status: "open", at }], myRole: null, latestAnalysis: null,
});
const entry = (seq) => ({
  id: `dddddddd-1111-4111-8111-${String(seq).padStart(12, "0")}`, seq, incidentId: id,
  kind: "note", occurredAt: at, summary: "Note", author: commander, nodeIds: [], data: { kind: "note" },
});

function setup() {
  const requests = { details: [], timeline: [] };
  const states = [];
  const errors = [];
  const load = (kind) => (incidentId, signal) => new Promise((resolve, reject) => {
    requests[kind].push({ incidentId, signal, resolve, reject });
  });
  const controller = createIncidentRoomController(id, {
    getIncident: load("details"), getTimeline: load("timeline"),
  }, (state) => states.push(state), (error) => errors.push(error));
  function respond(index, detail, entries) {
    requests.details[index].resolve(detail);
    requests.timeline[index].resolve(entries);
  }
  return { ...controller, requests, states, errors, respond, current: () => states.at(-1) };
}

test("loads the requested incident and timeline as one state, sorted by sequence", async () => {
  const room = setup();
  const done = room.refresh();
  assert.deepEqual(room.current(), { incident: null, timeline: [], phase: "loading", error: null });
  assert.equal(room.requests.details[0].incidentId, id);
  assert.equal(room.requests.timeline[0].incidentId, id);
  assert.equal(room.requests.details[0].signal, room.requests.timeline[0].signal);
  room.requests.details[0].resolve(incident());
  await Promise.resolve();
  assert.equal(room.current().phase, "loading");
  room.requests.timeline[0].resolve([entry(40), entry(2), entry(40)]);
  await done;
  assert.deepEqual(room.current(), { incident: incident(), timeline: [entry(2), entry(40)], phase: "ready", error: null });
});

test("a missing incident is not an empty or failed room and cancels the other request", async () => {
  const room = setup();
  const done = room.refresh();
  room.requests.details[0].reject(new ApiError("INCIDENT_NOT_FOUND", "Incident not found", 404));
  await done;
  assert.equal(room.requests.timeline[0].signal.aborted, true);
  assert.deepEqual(room.current(), { incident: null, timeline: [], phase: "not-found", error: null });
  assert.deepEqual(room.errors, []);
});

test("a timeline read failure never publishes a partially loaded room", async () => {
  const room = setup();
  const done = room.refresh();
  room.requests.details[0].resolve(incident());
  const error = new ApiError("NETWORK_ERROR", "Cannot reach the backend", 0);
  room.requests.timeline[0].reject(error);
  await done;
  assert.deepEqual(room.current(), { incident: null, timeline: [], phase: "error", error: error.message });
  assert.deepEqual(room.errors, [error]);
  const retry = room.refresh();
  room.respond(1, incident(), []);
  await retry;
  assert.equal(room.current().phase, "ready");
});

test("refresh keeps the last successful room and identifies failed data as stale", async () => {
  const room = setup();
  const first = room.refresh();
  room.respond(0, incident(2), [entry(2)]);
  await first;
  const next = room.refresh();
  assert.equal(room.current().phase, "refreshing");
  assert.deepEqual(room.current().incident, incident(2));
  room.requests.timeline[1].reject(new ApiError("NETWORK_ERROR", "Cannot reach the backend", 0));
  await next;
  assert.deepEqual(room.current(), { incident: incident(2), timeline: [entry(2)], phase: "error", error: "Cannot reach the backend" });
  const retry = room.refresh();
  room.respond(2, incident(3), [entry(2), entry(12)]);
  await retry;
  assert.deepEqual(room.current(), { incident: incident(3), timeline: [entry(2), entry(12)], phase: "ready", error: null });
});

test("a newer refresh supersedes both previous reads", async () => {
  const room = setup();
  const first = room.refresh();
  const second = room.refresh();
  assert.equal(room.requests.details[0].signal.aborted, true);
  assert.equal(room.requests.timeline[0].signal.aborted, true);
  room.respond(1, incident(4), [entry(10)]);
  await second;
  room.respond(0, incident(1), [entry(2)]);
  await first;
  assert.deepEqual(room.current(), { incident: incident(4), timeline: [entry(10)], phase: "ready", error: null });
});

test("disposal cancels reads, ignores late unauthorized responses and prevents further loads", async () => {
  const room = setup();
  const done = room.refresh();
  room.dispose();
  assert.equal(room.requests.details[0].signal.aborted, true);
  assert.equal(room.requests.timeline[0].signal.aborted, true);
  room.requests.details[0].reject(new ApiError("UNAUTHORIZED", "Session expired", 401));
  await done;
  await room.refresh();
  assert.equal(room.states.length, 1);
  assert.equal(room.requests.details.length, 1);
  assert.deepEqual(room.errors, []);
});
