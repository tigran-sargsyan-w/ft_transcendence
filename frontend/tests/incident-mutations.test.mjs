import test from "node:test";
import assert from "node:assert/strict";
import { createIncidentRoomController } from "../src/features/incidents/room-state.ts";
import { validateIncidentEdit } from "../src/features/incidents/validation.ts";
import { ApiError } from "../src/services/api.ts";

const id = "aaaaaaaa-1111-4111-8111-111111111111";
const at = "2026-12-08T12:00:00.000Z";
const commander = { id: "bbbbbbbb-1111-4111-8111-111111111111", displayName: "Commander", avatarUrl: null };
const otherCommander = "cccccccc-1111-4111-8111-111111111111";
const incident = (version = 1, changes = {}) => ({
  id, version, title: "Database unavailable", severity: "sev1", status: "open",
  environmentId: "env-dev", startedAt: at, resolvedAt: null, commander,
  seedNodeIds: ["svc:database"], participants: [], runbook: [],
  statusHistory: [{ status: "open", at }], myRole: null, latestAnalysis: null, ...changes,
});
const entry = { id: "dddddddd-1111-4111-8111-111111111111", seq: 4, incidentId: id,
  kind: "status_change", occurredAt: at, summary: "Status changed", author: commander, nodeIds: [], data: {} };
const draft = { title: incident().title, severity: "sev1", status: "open", commanderId: commander.id };

function setup() {
  const requests = { details: [], timeline: [], updates: [] };
  const states = [];
  const errors = [];
  const load = (kind) => (incidentId, signal) => new Promise((resolve, reject) => {
    requests[kind].push({ incidentId, signal, resolve, reject });
  });
  const room = createIncidentRoomController(id, {
    getIncident: load("details"), getTimeline: load("timeline"),
    updateIncident: (incidentId, changes, signal) => new Promise((resolve, reject) => {
      requests.updates.push({ incidentId, changes, signal, resolve, reject });
    }),
  }, (state) => states.push(state), (error) => errors.push(error));
  function respond(index, detail, entries = []) {
    requests.details[index].resolve(detail);
    requests.timeline[index].resolve(entries);
  }
  async function ready(detail = incident()) {
    const done = room.refresh();
    respond(requests.details.length - 1, detail);
    await done;
  }
  return { ...room, requests, states, errors, respond, ready, current: () => states.at(-1) };
}

test("edit validation sends only changed supported fields and the original version", () => {
  assert.deepEqual(validateIncidentEdit(incident(4), { ...draft, title: "  Renamed  ", severity: "sev2", status: "resolved", commanderId: otherCommander }), {
    ok: true, payload: { version: 4, title: "Renamed", severity: "sev2", status: "resolved", commanderId: otherCommander },
  });
  assert.deepEqual(validateIncidentEdit(incident(5, { status: "resolved" }), draft), { ok: true, payload: { version: 5, status: "open" } });
  assert.equal(validateIncidentEdit(incident(), { ...draft, commanderId: commander.id.toUpperCase() }).ok, false);
});

test("edit validation rejects unsupported values and unchanged drafts", () => {
  for (const changes of [{}, { title: " " }, { title: "a".repeat(201) }, { title: "bad\u0000text" }, { status: "mitigated" }, { severity: "sev5" }, { commanderId: "fake" }]) {
    assert.equal(validateIncidentEdit(incident(), { ...draft, ...changes }).ok, false);
  }
});

test("successful PATCH reconciles the incident and refreshes the timeline", async () => {
  const room = setup();
  await room.ready();
  const changes = { version: 1, status: "investigating" };
  const done = room.save(changes);
  assert.deepEqual(room.requests.updates[0].changes, changes);
  assert.equal(room.requests.updates[0].incidentId, id);
  const next = incident(2, { status: "investigating" });
  room.requests.updates[0].resolve(next);
  await Promise.resolve();
  assert.equal(room.current().incident.version, 2);
  room.respond(1, next, [entry]);
  assert.deepEqual(await done, { kind: "saved" });
  assert.deepEqual(room.current(), { incident: next, timeline: [entry], phase: "ready", error: null });
});

test("a 409 adopts authoritative conflict details, refreshes and never resends the draft", async () => {
  const room = setup();
  await room.ready();
  const done = room.save({ version: 1, severity: "sev2" });
  const newer = incident(3, { title: "Edited elsewhere" });
  room.requests.updates[0].reject(new ApiError("INCIDENT_VERSION_CONFLICT", "Changed", 409, newer));
  await Promise.resolve();
  assert.equal(room.current().incident.version, 3);
  room.respond(1, incident(4), [entry]);
  assert.equal((await done).kind, "conflict");
  assert.equal(room.current().incident.version, 4);
  assert.equal(room.requests.updates.length, 1);
  assert.deepEqual(room.errors, []);
});

test("malformed conflict details trigger a REST reload without replacing valid state", async () => {
  const room = setup();
  await room.ready();
  const done = room.save({ version: 1, title: "New title" });
  room.requests.updates[0].reject(new ApiError("INCIDENT_VERSION_CONFLICT", "Changed", 409, { version: 3 }));
  await Promise.resolve();
  assert.equal(room.current().incident.version, 1);
  room.respond(1, incident(3));
  assert.equal((await done).kind, "conflict");
  assert.equal(room.current().incident.version, 3);
});

test("an editor with an outdated base version cannot submit and concurrent saves are blocked", async () => {
  const room = setup();
  await room.ready(incident(2));
  assert.equal((await room.save({ version: 1, title: "Old draft" })).kind, "conflict");
  assert.equal(room.requests.updates.length, 0);
  const done = room.save({ version: 2, severity: "sev2" });
  assert.equal((await room.save({ version: 2, title: "Other draft" })).kind, "error");
  room.requests.updates[0].resolve(incident(3));
  await Promise.resolve();
  room.respond(1, incident(3));
  assert.equal((await done).kind, "saved");
  assert.equal(room.requests.updates.length, 1);
});

test("an uncertain mutation outcome refreshes and requires review rather than retrying", async () => {
  const room = setup();
  await room.ready();
  const done = room.save({ version: 1, severity: "sev2" });
  room.requests.updates[0].reject(new ApiError("NETWORK_ERROR", "Lost response", 0));
  await Promise.resolve();
  room.respond(1, incident(2, { severity: "sev2" }));
  const result = await done;
  assert.equal(result.kind, "conflict");
  assert.match(result.message, /may have succeeded/);
  assert.equal(room.current().incident.version, 2);
  assert.equal(room.requests.updates.length, 1);
});

test("backend validation failure preserves room and exposes the error without automatic retry", async () => {
  const room = setup();
  await room.ready();
  const done = room.save({ version: 1, commanderId: otherCommander });
  const error = new ApiError("VALIDATION_ERROR", "Unknown user", 400);
  room.requests.updates[0].reject(error);
  assert.deepEqual(await done, { kind: "error", message: "Unknown user" });
  assert.deepEqual(room.errors, [error]);
  assert.equal(room.current().incident.version, 1);
  assert.equal(room.requests.details.length, 1);
});

test("disposal aborts a pending PATCH and ignores its late response", async () => {
  const room = setup();
  await room.ready();
  const done = room.save({ version: 1, status: "resolved" });
  room.dispose();
  assert.equal(room.requests.updates[0].signal.aborted, true);
  room.requests.updates[0].resolve(incident(2));
  assert.deepEqual(await done, { kind: "cancelled" });
  assert.equal(room.current().incident.version, 1);
  assert.equal(room.requests.details.length, 1);
});
