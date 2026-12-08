import test from "node:test";
import assert from "node:assert/strict";
import {
  isIncidentId, readIncident, readIncidentList, readIncidentUpdated, readTimeline, readTimelineEntryAdded,
} from "../src/features/incidents/protocol.ts";
import {
  adoptIncidentSnapshot, applyIncidentUpdate, applyTimelineEntry, initialIncidentRoomState, mergeTimeline,
} from "../src/features/incidents/state.ts";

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
const state = (version = 1, timeline = []) => adoptIncidentSnapshot(initialIncidentRoomState, incident(version), timeline);

test("accepts real v1 incident and list responses including an empty list", () => {
  assert.equal(isIncidentId(id.toUpperCase()), true);
  assert.equal(isIncidentId("inc-0042"), false);
  assert.deepEqual(readIncident(incident(), id.toUpperCase()), incident());
  assert.deepEqual(readIncidentList([]), []);
  assert.deepEqual(readIncidentList([incident()]), [incident()]);
  assert.equal(readIncidentList([incident(), incident()]), null);
});

test("rejects malformed or unsupported incident data rather than fabricating defaults", () => {
  const invalid = [null, {}, { ...incident(), version: 0 }, { ...incident(), version: 1.5 },
    { ...incident(), status: "mitigated" }, { ...incident(), commander: null },
    { ...incident(), startedAt: "yesterday" }, { ...incident(), runbook: undefined },
    { ...incident(), latestAnalysis: {} }, { ...incident(), participants: [commander] },
    { ...incident(), statusHistory: [{ status: "mitigated", at }] }];
  for (const value of invalid) assert.equal(readIncident(value, id), null);
  assert.equal(readIncident(incident(), otherId), null);
  assert.equal(readIncidentList([{ ...incident(), severity: "sev5" }]), null);
});

test("accepts nullable timeline authors and rejects entries belonging to another incident", () => {
  const system = { ...entry(9), author: null };
  assert.deepEqual(readTimeline([system, entry(14)], id), [system, entry(14)]);
  assert.deepEqual(readTimeline([], id), []);
  assert.equal(readTimeline([entry(9, otherId)], id), null);
  assert.equal(readTimeline([{ ...entry(9), seq: -1 }], id), null);
  assert.equal(readTimeline([{ ...entry(9), data: [] }], id), null);
});

test("validates realtime envelopes and both outer and nested room identity", () => {
  const update = message("incident:updated", { incidentId: id, incident: incident(2) });
  assert.deepEqual(readIncidentUpdated(update, id), incident(2));
  assert.equal(readIncidentUpdated(update, otherId), null);
  assert.equal(readIncidentUpdated({ ...update, event: "wrong" }, id), null);
  assert.equal(readIncidentUpdated({ ...update, timestamp: "invalid" }, id), null);
  assert.equal(readIncidentUpdated(message("incident:updated", { incidentId: id, incident: incident(2, otherId) }), id), null);
  const note = message("timeline:entry_added", { incidentId: id, entry: entry(7) });
  assert.deepEqual(readTimelineEntryAdded(note, id), entry(7));
  assert.equal(readTimelineEntryAdded(message("timeline:entry_added", { incidentId: id, entry: entry(7, otherId) }), id), null);
});

test("ignores duplicate and older versions, applies next version, and requests resync on a version gap", () => {
  const current = state(4);
  assert.deepEqual(applyIncidentUpdate(current, incident(3)), { kind: "ignored", state: current });
  assert.deepEqual(applyIncidentUpdate(current, incident(4)), { kind: "ignored", state: current });
  assert.deepEqual(applyIncidentUpdate(current, incident(5)), { kind: "applied", state: state(5) });
  assert.deepEqual(applyIncidentUpdate(current, incident(7)), { kind: "resync", state: current });
  assert.deepEqual(applyIncidentUpdate(current, incident(5, otherId)), { kind: "ignored", state: current });
  assert.deepEqual(applyIncidentUpdate(initialIncidentRoomState, incident(2)), { kind: "resync", state: initialIncidentRoomState });
});

test("REST synchronization cannot replace a newer live version or discard received notes", () => {
  const current = state(5, [entry(40)]);
  const result = adoptIncidentSnapshot(current, incident(4), [entry(2), entry(12)]);
  assert.equal(result.incident.version, 5);
  assert.deepEqual(result.timeline.map((item) => item.seq), [2, 12, 40]);
  assert.deepEqual(current, state(5, [entry(40)]));
});

test("authoritative snapshot can advance across versions and deduplicates entries", () => {
  const result = adoptIncidentSnapshot(state(1, [entry(12)]), incident(8), [entry(12), entry(2), entry(40)]);
  assert.equal(result.incident.version, 8);
  assert.deepEqual(result.timeline.map((item) => item.seq), [2, 12, 40]);
});

test("timeline accepts gaps, sorts out-of-order notes, ignores duplicate and other-room entries", () => {
  const current = state(4, [entry(40)]);
  const next = applyTimelineEntry(current, entry(2));
  assert.deepEqual(next.timeline.map((item) => item.seq), [2, 40]);
  assert.equal(next.incident.version, 4);
  assert.equal(applyTimelineEntry(next, entry(40)), next);
  assert.equal(applyTimelineEntry(next, entry(5, otherId)), next);
  assert.deepEqual(mergeTimeline(id, [entry(40), entry(2, otherId)], [entry(2), entry(40)]), [entry(2), entry(40)]);
});

test("changing rooms does not leak previous incident state or timeline", () => {
  const result = adoptIncidentSnapshot(state(9, [entry(40)]), incident(1, otherId), [entry(7, otherId)]);
  assert.equal(result.incident.id, otherId);
  assert.equal(result.incident.version, 1);
  assert.deepEqual(result.timeline, [entry(7, otherId)]);
});

test("incident REST client uses existing cookie transport and encodes supported query filters", async (t) => {
  const { listIncidents, getTimeline } = await import("../src/features/incidents/api.ts");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return Response.json({ data: [] });
  });
  const controller = new AbortController();
  assert.deepEqual(await listIncidents({ status: "open", environmentId: "env/a" }, controller.signal), []);
  assert.deepEqual(await getTimeline(id, { kind: ["note", "action"], order: "asc" }), []);
  assert.equal(calls[0].url, "/api/v1/incidents?status=open&environmentId=env%2Fa");
  assert.equal(calls[0].options.credentials, "include");
  assert.equal(calls[0].options.signal.aborted, false);
  controller.abort();
  assert.equal(calls[0].options.signal.aborted, true);
  assert.equal(calls[1].options.signal.aborted, false);
  assert.equal(calls[1].url, `/api/v1/incidents/${id}/timeline?kind=note%2Caction&order=asc`);
});

test("REST mutations send the contract payload and preserve conflict details", async (t) => {
  const { createIncident, updateIncident, addNote } = await import("../src/features/incidents/api.ts");
  const { ApiError } = await import("../src/services/api.ts");
  const calls = [];
  let response = Response.json({ data: incident() }, { status: 201 });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return response;
  });
  const create = { title: "Database unavailable", severity: "sev1", environmentId: "env-dev", seedNodeIds: ["svc:database"] };
  assert.deepEqual(await createIncident(create), incident());
  assert.equal(calls[0].options.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].options.body), create);
  const details = incident(3);
  response = Response.json({ error: { code: "INCIDENT_VERSION_CONFLICT", message: "Changed", details } }, { status: 409 });
  await assert.rejects(updateIncident(id, { version: 1, status: "investigating" }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 409);
    assert.deepEqual(error.details, details);
    return true;
  });
  assert.equal(calls[1].options.method, "PATCH");
  assert.deepEqual(JSON.parse(calls[1].options.body), { version: 1, status: "investigating" });
  response = Response.json({ data: entry(7) }, { status: 201 });
  assert.deepEqual(await addNote(id, "Note"), entry(7));
  assert.equal(calls[2].url, `/api/v1/incidents/${id}/notes`);
  assert.deepEqual(JSON.parse(calls[2].options.body), { body: "Note" });
});

test("REST client rejects malformed success responses and mismatched room identities", async (t) => {
  const { getIncident, listIncidents, getTimeline, addNote } = await import("../src/features/incidents/api.ts");
  let data = null;
  t.mock.method(globalThis, "fetch", async () => Response.json({ data }));
  await assert.rejects(listIncidents(), { code: "INVALID_INCIDENT_RESPONSE" });
  data = incident(1, otherId);
  await assert.rejects(getIncident(id), { code: "INVALID_INCIDENT_RESPONSE" });
  data = [entry(2, otherId)];
  await assert.rejects(getTimeline(id), { code: "INVALID_INCIDENT_RESPONSE" });
  data = entry(3, otherId);
  await assert.rejects(addNote(id, "Note"), { code: "INVALID_INCIDENT_RESPONSE" });
});
