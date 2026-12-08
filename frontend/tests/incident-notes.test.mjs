import test from "node:test";
import assert from "node:assert/strict";
import { createIncidentRoomController } from "../src/features/incidents/room-state.ts";
import { validateIncidentNote } from "../src/features/incidents/validation.ts";
import { ApiError } from "../src/services/api.ts";

const id = "aaaaaaaa-1111-4111-8111-111111111111";
const at = "2026-12-08T12:00:00.000Z";
const commander = { id: "bbbbbbbb-1111-4111-8111-111111111111", displayName: "Commander", avatarUrl: null };
const incident = {
  id, version: 3, title: "Database unavailable", severity: "sev1", status: "open",
  environmentId: "env-dev", startedAt: at, resolvedAt: null, commander,
  seedNodeIds: ["svc:database"], participants: [], runbook: [],
  statusHistory: [{ status: "open", at }], myRole: null, latestAnalysis: null,
};
const entry = (seq) => ({
  id: `dddddddd-1111-4111-8111-${String(seq).padStart(12, "0")}`, seq, incidentId: id,
  kind: "note", occurredAt: at, summary: "Note", author: commander, nodeIds: [], data: { kind: "note" },
});

function setup() {
  const requests = { details: [], timeline: [], notes: [], updates: [] };
  const states = [];
  const errors = [];
  const load = (kind) => (incidentId, signal) => new Promise((resolve, reject) => {
    requests[kind].push({ incidentId, signal, resolve, reject });
  });
  const room = createIncidentRoomController(id, {
    getIncident: load("details"), getTimeline: load("timeline"),
    addNote: (incidentId, body, signal) => new Promise((resolve, reject) => {
      requests.notes.push({ incidentId, body, signal, resolve, reject });
    }),
    updateIncident: (incidentId, changes, signal) => new Promise((resolve, reject) => {
      requests.updates.push({ incidentId, changes, signal, resolve, reject });
    }),
  }, (state) => states.push(state), (error) => errors.push(error));
  function respond(index, entries = []) {
    requests.details[index].resolve(incident);
    requests.timeline[index].resolve(entries);
  }
  async function ready(entries = []) {
    const done = room.refresh();
    respond(requests.details.length - 1, entries);
    await done;
  }
  return { ...room, requests, states, errors, respond, ready, current: () => states.at(-1) };
}

test("note validation trims text, accepts multiline Unicode and enforces the UTF-16 limit", () => {
  assert.deepEqual(validateIncidentNote("  First line\nSecond line 🔥  "), { ok: true, body: "First line\nSecond line 🔥" });
  assert.equal(validateIncidentNote("😀".repeat(1000)).ok, true);
  for (const body of [" ", "x".repeat(2001), "😀".repeat(1001), "bad\u0000text", "\ud800"]) {
    assert.equal(validateIncidentNote(body).ok, false);
  }
});

test("invalid notes or writes before the initial load do not reach the API", async () => {
  const room = setup();
  assert.equal((await room.postNote("Note")).kind, "error");
  await room.ready();
  assert.equal((await room.postNote(" ")).kind, "error");
  assert.equal(room.requests.notes.length, 0);
});

test("successful POST reconciles by sequence without changing the incident version", async () => {
  const room = setup();
  await room.ready([entry(40)]);
  const done = room.postNote("  Note  ");
  assert.equal(room.requests.notes[0].incidentId, id);
  assert.equal(room.requests.notes[0].body, "Note");
  room.requests.notes[0].resolve(entry(7));
  assert.deepEqual(await done, { kind: "saved" });
  assert.deepEqual(room.current().timeline.map((item) => item.seq), [7, 40]);
  assert.equal(room.current().incident.version, 3);
});

test("a refresh overlapping a note response cannot duplicate or drop the saved entry", async () => {
  const room = setup();
  await room.ready([entry(2)]);
  const note = room.postNote("Note");
  const refresh = room.refresh();
  room.requests.notes[0].resolve(entry(7));
  assert.equal((await note).kind, "saved");
  room.respond(1, [entry(2)]);
  await refresh;
  assert.deepEqual(room.current().timeline.map((item) => item.seq), [2, 7]);
  await room.ready([entry(2), entry(7), entry(7)]);
  assert.deepEqual(room.current().timeline.map((item) => item.seq), [2, 7]);
});

test("the shared mutation lock blocks duplicate notes and concurrent incident edits", async () => {
  const room = setup();
  await room.ready();
  const done = room.postNote("Note");
  assert.equal((await room.postNote("Note")).kind, "error");
  assert.equal((await room.save({ version: 3, status: "resolved" })).kind, "error");
  assert.equal(room.requests.notes.length, 1);
  assert.equal(room.requests.updates.length, 0);
  room.requests.notes[0].resolve(entry(7));
  await done;
});

test("a definite backend rejection preserves data and permits a corrected submission", async () => {
  const room = setup();
  await room.ready();
  const done = room.postNote("Note");
  const error = new ApiError("VALIDATION_ERROR", "Invalid note", 400);
  room.requests.notes[0].reject(error);
  assert.deepEqual(await done, { kind: "error", message: "Invalid note" });
  assert.deepEqual(room.errors, [error]);
  assert.deepEqual(room.current().timeline, []);
  const retry = room.postNote("Corrected note");
  room.requests.notes[1].resolve(entry(7));
  assert.equal((await retry).kind, "saved");
});

test("an uncertain POST outcome reloads the timeline without repeating the request", async () => {
  const room = setup();
  await room.ready();
  const done = room.postNote("Note");
  room.requests.notes[0].reject(new ApiError("NETWORK_ERROR", "Lost response", 0));
  await Promise.resolve();
  room.respond(1, [entry(7)]);
  const result = await done;
  assert.equal(result.kind, "uncertain");
  assert.match(result.message, /may have been saved/);
  assert.deepEqual(room.current().timeline, [entry(7)]);
  assert.equal(room.requests.notes.length, 1);
});

test("an unexpected response cannot be inserted as a note and requires reconciliation", async () => {
  const room = setup();
  await room.ready();
  const done = room.postNote("Note");
  room.requests.notes[0].resolve({ ...entry(7), kind: "action" });
  await Promise.resolve();
  room.respond(1, []);
  assert.equal((await done).kind, "uncertain");
  assert.deepEqual(room.current().timeline, []);
});

test("leaving a room aborts its pending note request and ignores late responses", async () => {
  const room = setup();
  await room.ready();
  const done = room.postNote("Note");
  room.dispose();
  assert.equal(room.requests.notes[0].signal.aborted, true);
  room.requests.notes[0].resolve(entry(7));
  assert.equal((await done).kind, "cancelled");
  assert.deepEqual(room.current().timeline, []);
  assert.equal((await room.postNote("Note")).kind, "cancelled");
});
