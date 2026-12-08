import test from "node:test";
import assert from "node:assert/strict";
import { createIncidentRoomController } from "../src/features/incidents/room-state.ts";
import { createIncidentRoomTransport } from "../src/features/incidents/room-transport.ts";

const id = "aaaaaaaa-1111-4111-8111-111111111111";
const otherId = "bbbbbbbb-1111-4111-8111-111111111111";
const at = "2026-12-08T12:00:00.000Z";
const commander = { id: "cccccccc-1111-4111-8111-111111111111", displayName: "Commander", avatarUrl: null };
const incident = (version = 1, incidentId = id) => ({
  id: incidentId, version, title: "Database unavailable", severity: "sev1", status: "open",
  environmentId: "env-dev", startedAt: at, resolvedAt: null, commander,
  seedNodeIds: ["svc:database"], participants: [], runbook: [],
  statusHistory: [{ status: "open", at }], myRole: null, latestAnalysis: null,
});
const entry = (seq, incidentId = id) => ({
  id: `dddddddd-1111-4111-8111-${String(seq).padStart(12, "0")}`, seq, incidentId,
  kind: "note", occurredAt: at, summary: "Note", author: commander, nodeIds: [], data: { kind: "note" },
});
const message = (event, payload) => ({ event, payload, timestamp: at });
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

function fakeSocket(connected = true) {
  const listeners = new Map();
  const commands = [];
  const socket = {
    connected, active: true, id: connected ? "connection-1" : undefined,
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(listener);
    },
    off(event, listener) { listeners.get(event)?.delete(listener); },
    timeout(ms) {
      return { emit(event, payload, ack) { commands.push({ event, payload, ack, ms }); } };
    },
  };
  function emit(event, payload) {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(payload);
  }
  function disconnect() {
    socket.connected = false;
    socket.id = undefined;
    emit("disconnect", "transport close");
  }
  function connect() {
    socket.connected = true;
    socket.id = "connection-2";
    emit("connect");
  }
  function ackJoin(index = 0, incidentId = id) {
    commands.filter((command) => command.event === "incident:join")[index].ack(null, { data: { incidentId } });
  }
  return { socket, listeners, commands, emit, disconnect, connect, ackJoin,
    joins: () => commands.filter((command) => command.event === "incident:join"),
    leaves: () => commands.filter((command) => command.event === "incident:leave") };
}

function setup(connected = true) {
  const connection = fakeSocket(connected);
  const requests = { details: [], timeline: [], updates: [], notes: [] };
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
    addNote: (incidentId, body, signal) => new Promise((resolve, reject) => {
      requests.notes.push({ incidentId, body, signal, resolve, reject });
    }),
  }, (state) => states.push(state), (error) => errors.push(error), createIncidentRoomTransport(connection.socket));
  function respond(index, detail, entries = []) {
    requests.details[index].resolve(detail);
    requests.timeline[index].resolve(entries);
  }
  async function ready(detail = incident(), entries = []) {
    connection.ackJoin();
    respond(0, detail, entries);
    await flush();
  }
  function update(value) { connection.emit("incident:updated", message("incident:updated", { incidentId: value.id, incident: value })); }
  function note(value) { connection.emit("timeline:entry_added", message("timeline:entry_added", { incidentId: value.incidentId, entry: value })); }
  return { ...connection, ...room, requests, states, errors, respond, ready, update, note, current: () => states.at(-1) };
}

test("installs room listeners before join and loads REST only after a matching acknowledgement", async () => {
  const room = setup();
  assert.equal(room.current().phase, "joining");
  assert.equal(room.listeners.get("incident:updated").size, 1);
  assert.equal(room.listeners.get("timeline:entry_added").size, 1);
  assert.deepEqual(room.joins()[0].payload, { incidentId: id });
  assert.equal(room.joins()[0].ms, 5000);
  assert.equal(room.requests.details.length, 0);
  await room.refresh();
  assert.equal(room.joins().length, 1);
  await room.ready();
  assert.equal(room.current().phase, "ready");
  assert.equal(room.requests.details.length, 1);
});

test("buffers updates before acknowledgement and during REST, orders versions and deduplicates entries", async () => {
  const room = setup();
  room.update(incident(3));
  room.note(entry(9));
  room.ackJoin();
  room.update(incident(2));
  room.note(entry(4));
  room.note(entry(9));
  room.respond(0, incident(), [entry(2), entry(4)]);
  await flush();
  assert.equal(room.current().phase, "ready");
  assert.equal(room.current().incident.version, 3);
  assert.deepEqual(room.current().timeline.map((item) => item.seq), [2, 4, 9]);
  assert.equal(room.requests.details.length, 1);
});

test("ready room applies contiguous updates and notes without extra REST or cross-room data", async () => {
  const room = setup();
  await room.ready(incident(2), [entry(4)]);
  room.update(incident(3));
  room.update(incident(2));
  room.update(incident(9, otherId));
  room.note(entry(2));
  room.note(entry(4));
  room.note(entry(3, otherId));
  assert.equal(room.current().incident.version, 3);
  assert.deepEqual(room.current().timeline.map((item) => item.seq), [2, 4]);
  assert.equal(room.requests.details.length, 1);
});

test("version gap triggers REST resynchronization and retains intervening events", async () => {
  const room = setup();
  await room.ready();
  room.update(incident(4));
  assert.equal(room.current().phase, "refreshing");
  assert.equal(room.current().incident.version, 1);
  room.note(entry(7));
  room.update(incident(5));
  room.respond(1, incident(4), [entry(2)]);
  await flush();
  assert.equal(room.current().phase, "ready");
  assert.equal(room.current().incident.version, 5);
  assert.deepEqual(room.current().timeline.map((item) => item.seq), [2, 7]);
});

test("a gap during initial synchronization causes a bounded second read", async () => {
  const room = setup();
  room.ackJoin();
  room.update(incident(4));
  room.respond(0, incident(), [entry(2)]);
  await flush();
  assert.equal(room.requests.details.length, 2);
  assert.notEqual(room.current().phase, "ready");
  room.respond(1, incident(3), [entry(2), entry(7)]);
  await flush();
  assert.equal(room.current().phase, "ready");
  assert.equal(room.current().incident.version, 4);
  assert.deepEqual(room.current().timeline.map((item) => item.seq), [2, 7]);
});

test("an unresolved version gap is explicitly unavailable rather than marked live", async () => {
  const room = setup();
  room.ackJoin();
  room.update(incident(9));
  room.respond(0, incident());
  await flush();
  room.respond(1, incident());
  await flush();
  assert.equal(room.current().phase, "error");
  assert.equal(room.requests.details.length, 2);
  const retry = room.refresh();
  room.respond(2, incident(9));
  await retry;
  assert.equal(room.current().phase, "ready");
});

test("disconnect cancels in-flight reads, rejects stale responses and rejoins before REST", async () => {
  const room = setup();
  await room.ready(incident(2), [entry(2)]);
  const old = room.refresh();
  room.disconnect();
  assert.equal(room.requests.details[1].signal.aborted, true);
  assert.equal(room.current().phase, "disconnected");
  assert.equal((await room.save({ version: 2, status: "resolved" })).kind, "error");
  assert.equal((await room.postNote("Note")).kind, "error");
  room.connect();
  assert.equal(room.current().phase, "joining");
  assert.equal(room.requests.details.length, 2);
  room.ackJoin(1);
  room.respond(2, incident(5), [entry(2), entry(8)]);
  await flush();
  room.respond(1, incident(2), []);
  await old;
  assert.equal(room.current().phase, "ready");
  assert.equal(room.current().incident.version, 5);
  assert.deepEqual(room.current().timeline.map((item) => item.seq), [2, 8]);
});

test("offline initial state waits for the shared socket and ignores old join acknowledgements", async () => {
  const room = setup(false);
  assert.equal(room.current().phase, "disconnected");
  assert.equal(room.joins().length, 0);
  room.connect();
  room.disconnect();
  room.connect();
  room.ackJoin(0);
  assert.equal(room.requests.details.length, 0);
  room.ackJoin(1);
  room.respond(0, incident());
  await flush();
  assert.equal(room.current().phase, "ready");
});

test("join errors are explicit, retryable and never start REST before acknowledgement", async () => {
  const room = setup();
  room.joins()[0].ack(new Error("timeout"));
  assert.equal(room.current().phase, "error");
  assert.match(room.current().error, /INCIDENT_JOIN_TIMEOUT/);
  assert.equal(room.requests.details.length, 0);
  await room.refresh();
  room.joins()[1].ack(null, { error: { code: "TOO_MANY_REQUESTS" } });
  assert.match(room.current().error, /TOO_MANY_REQUESTS/);
  await room.refresh();
  room.ackJoin(2, otherId);
  assert.match(room.current().error, /INVALID_INCIDENT_JOIN_RESPONSE/);
  await room.refresh();
  room.ackJoin(3);
  room.respond(0, incident());
  await flush();
  assert.equal(room.current().phase, "ready");
});

test("not-found and unauthorized join errors do not look like empty rooms", () => {
  const missing = setup();
  missing.joins()[0].ack(null, { error: { code: "INCIDENT_NOT_FOUND" } });
  assert.equal(missing.current().phase, "not-found");
  assert.equal(missing.requests.details.length, 0);
  const denied = setup();
  denied.joins()[0].ack(null, { error: { code: "UNAUTHORIZED" } });
  assert.equal(denied.current().phase, "error");
  assert.equal(denied.errors[0].status, 401);
  assert.equal(denied.requests.details.length, 0);
});

test("malformed current-room events trigger resync while unrelated room messages are ignored", async () => {
  const room = setup();
  await room.ready();
  room.emit("incident:updated", message("incident:updated", { incidentId: otherId, incident: null }));
  assert.equal(room.requests.details.length, 1);
  room.emit("incident:updated", message("incident:updated", { incidentId: id, incident: null }));
  assert.equal(room.current().phase, "refreshing");
  room.respond(1, incident(3));
  await flush();
  assert.equal(room.current().phase, "ready");
  assert.equal(room.current().incident.version, 3);
});

test("REST note response and socket echo reconcile exactly once even during a refresh", async () => {
  const room = setup();
  await room.ready(incident(3));
  const done = room.postNote("Note");
  room.note(entry(7));
  const refresh = room.refresh();
  room.requests.notes[0].resolve(entry(7));
  assert.equal((await done).kind, "saved");
  room.respond(1, incident(3), [entry(7)]);
  await refresh;
  assert.deepEqual(room.current().timeline, [entry(7)]);
  assert.equal(room.current().incident.version, 3);
});

test("a write may finish offline but must not mark the room live before reconnect", async () => {
  const room = setup();
  await room.ready();
  const done = room.save({ version: 1, severity: "sev2" });
  room.disconnect();
  assert.equal(room.requests.updates[0].signal.aborted, false);
  room.requests.updates[0].resolve(incident(2));
  assert.equal((await done).kind, "saved");
  assert.equal(room.current().phase, "disconnected");
  assert.equal(room.current().incident.version, 2);
  assert.equal(room.requests.details.length, 1);
  room.connect();
  room.ackJoin(1);
  room.respond(1, incident(2), [entry(7)]);
  await flush();
  assert.equal(room.current().phase, "ready");
  assert.deepEqual(room.current().timeline, [entry(7)]);
});

test("disposal leaves its room, cancels reads, and removes only its own listeners", async () => {
  const room = setup();
  const unrelated = () => {};
  room.socket.on("connect", unrelated);
  room.ackJoin();
  room.dispose();
  assert.equal(room.requests.details[0].signal.aborted, true);
  assert.deepEqual(room.leaves()[0].payload, { incidentId: id });
  assert.deepEqual([...room.listeners.get("connect")], [unrelated]);
  assert.equal(room.listeners.get("incident:updated").size, 0);
  const count = room.states.length;
  room.respond(0, incident(3));
  room.update(incident(4));
  await flush();
  assert.equal(room.states.length, count);
});

test("late join acknowledgement cleans up a left room but never leaves its replacement", () => {
  const connection = fakeSocket();
  const first = createIncidentRoomTransport(connection.socket);
  first.join(id, () => {});
  first.leave(id);
  assert.equal(connection.leaves().length, 1);
  connection.ackJoin(0);
  assert.equal(connection.leaves().length, 2);
  const second = createIncidentRoomTransport(connection.socket);
  const third = createIncidentRoomTransport(connection.socket);
  second.join(id, () => {});
  second.leave(id);
  third.join(id, () => {});
  connection.ackJoin(1);
  second.leave(id);
  assert.equal(connection.leaves().length, 3);
  connection.ackJoin(2);
  third.leave(id);
  assert.equal(connection.leaves().length, 4);
});
