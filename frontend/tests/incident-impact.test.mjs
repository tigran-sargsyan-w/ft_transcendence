import test from "node:test";
import assert from "node:assert/strict";
import { incidentImpactView } from "../src/features/incidents/impact-state.ts";
import { createAnalysisController, initialAnalysisState } from "../src/features/topology/analysis-state.ts";
import { ApiError } from "../src/services/api.ts";

const at = "2026-12-08T12:00:00.000Z";
const incident = { environmentId: "env-dev", seedNodeIds: ["volume:db", "svc:db"] };
const graph = {
  schemaVersion: 1, environmentId: incident.environmentId, epoch: "epoch", revision: 3,
  lastSnapshotCapturedAt: at,
  nodes: [
    { id: "volume:db", kind: "volume", label: "Data volume", status: "healthy" },
    { id: "svc:db", kind: "service", label: "Database", status: "down" },
    { id: "svc:api", kind: "service", label: "API", status: "degraded" },
    { id: "svc:web", kind: "service", label: "Web", status: "healthy" },
    { id: "host:dev", kind: "host", label: "Host", status: "down" },
  ],
  edges: [{ id: "api-db", source: "svc:api", target: "svc:db", kind: "depends_on" }],
};
const blastRadius = {
  seedNodeIds: [...incident.seedNodeIds].reverse(), affectedNodeIds: [...incident.seedNodeIds, "svc:api"],
  affectedEdgeIds: ["api-db"], depthByNodeId: { "volume:db": 0, "svc:db": 0, "svc:api": 1 },
};
const emptySlot = { pending: false, result: null, obsolete: false, generation: null, error: null, seeds: [] };
const slot = { ...emptySlot, generation: 1, seeds: incident.seedNodeIds, result: {
  environmentId: incident.environmentId, topologyRevision: "epoch:3", analyzedAt: at,
  freshness: "current", results: { blastRadius },
} };
const ready = (changes = {}) => ({ phase: "ready", generation: 1, graph, collectorStatus: { stale: false, since: null }, error: null, ...changes });
function view(overrides = {}) {
  const analysis = overrides.slot ?? slot;
  const state = overrides.freshness && analysis.result
    ? { ...analysis, result: { ...analysis.result, freshness: overrides.freshness } } : analysis;
  return incidentImpactView(overrides.incident ?? incident,
    ready({ ...(Object.hasOwn(overrides, "graph") ? { graph: overrides.graph } : {}), ...overrides.topology }), state);
}

test("current incident impact keeps the full graph and excludes origins and non-services from service counts", () => {
  const result = view();
  assert.equal(result.graph, graph);
  assert.equal(result.blastRadius, blastRadius);
  assert.deepEqual(result.seedLabels, ["Data volume", "Database"]);
  assert.equal(result.down, 1);
  assert.equal(result.healthy, 1);
  assert.equal(result.impacted, 1);
  assert.equal(result.blockedReason, null);
  assert.equal(result.resultFreshness, "current");
});

test("no analysis never implies zero affected services; health counts remain available", () => {
  const result = view({ slot: emptySlot, freshness: null });
  assert.equal(result.impacted, null);
  assert.equal(result.blastRadius, undefined);
  assert.equal(result.resultFreshness, null);
  assert.equal(result.down, 1);
});

test("a valid current result with only origins is an authoritative zero", () => {
  const result = view({ slot: { ...slot, result: { ...slot.result, results: { blastRadius: {
    seedNodeIds: incident.seedNodeIds, affectedNodeIds: incident.seedNodeIds, affectedEdgeIds: [],
    depthByNodeId: { "volume:db": 0, "svc:db": 0 },
  } } } } });
  assert.equal(result.impacted, 0);
});

test("stale and unverifiable analyses hide all blast-radius findings while keeping live health", () => {
  for (const freshness of ["stale", "unverifiable"]) {
    const result = view({ freshness });
    assert.equal(result.resultFreshness, freshness);
    assert.equal(result.blastRadius, undefined);
    assert.equal(result.impacted, null);
    assert.equal(result.healthy, 1);
  }
});

test("offline or stale topology exposes no graph or numeric health counts", () => {
  const result = view({ graph: null, freshness: "stale" });
  assert.equal(result.graph, null);
  assert.equal(result.down, null);
  assert.equal(result.healthy, null);
  assert.equal(result.impacted, null);
  assert.deepEqual(result.seedLabels, incident.seedNodeIds);
  assert.match(result.blockedReason, /current topology/);
});

test("the graph of another environment must not describe an incident", () => {
  const result = view({ graph: { ...graph, environmentId: "other-env" }, freshness: "stale" });
  assert.equal(result.graph, null);
  assert.equal(result.blastRadius, undefined);
  assert.equal(result.down, null);
  assert.match(result.blockedReason, /different environment/);
});

test("removed origin IDs remain visible and block analysis instead of silently dropping seeds", () => {
  const result = view({ graph: { ...graph, nodes: graph.nodes.filter((node) => node.id !== "volume:db") }, freshness: "stale" });
  assert.deepEqual(result.seedLabels, ["volume:db", "Database"]);
  assert.match(result.blockedReason, /volume:db/);
  assert.equal(result.blastRadius, undefined);
  assert.equal(result.impacted, null);
});

test("results for another seed set or environment are not accepted as incident impact", () => {
  for (const changed of [
    { ...slot, seeds: ["svc:db"] },
    { ...slot, result: { ...slot.result, environmentId: "other-env" } },
    { ...slot, result: { ...slot.result, results: { blastRadius: { ...blastRadius, seedNodeIds: ["svc:db"] } } } },
  ]) {
    const result = view({ slot: changed });
    assert.equal(result.resultFreshness, "unverifiable");
    assert.equal(result.blastRadius, undefined);
    assert.equal(result.impacted, null);
  }
});

test("pending and failed analyses cannot show previous findings", () => {
  for (const changed of [{ ...slot, pending: true }, { ...slot, error: "ANALYSIS_FAILED" }]) {
    const result = view({ slot: changed });
    assert.equal(result.blastRadius, undefined);
    assert.equal(result.impacted, null);
  }
});

test("invalid empty, duplicate or oversized origin sets cannot request an analysis", () => {
  for (const seedNodeIds of [[], ["svc:db", "svc:db"], Array.from({ length: 51 }, (_, index) => `svc:${index}`)]) {
    const result = view({ incident: { ...incident, seedNodeIds } });
    assert.match(result.blockedReason, /invalid origin nodes/);
    assert.equal(result.impacted, null);
  }
});

test("revision, reconnect generation and collector freshness invalidate the impact view immediately", () => {
  for (const topology of [ready({ graph: { ...graph, revision: 4 } }), ready({ generation: 2 }),
    ready({ phase: "disconnected" }), ready({ collectorStatus: { stale: true, since: at } })]) {
    const result = incidentImpactView(incident, topology, slot);
    assert.equal(result.resultFreshness, "stale");
    assert.equal(result.blastRadius, undefined);
    assert.equal(result.impacted, null);
  }
});

function controllerHarness(autoCritical) {
  const requests = [], states = [], errors = [], timers = new Map();
  let id = 0;
  const controller = createAnalysisController((environmentId, kind, seeds, signal) => new Promise((resolve, reject) => {
    requests.push({ environmentId, kind, seeds, signal, resolve, reject });
  }), (state) => states.push(state), (error) => errors.push(error), (callback, delay) => {
    const timer = ++id;
    timers.set(timer, { callback, delay });
    return () => timers.delete(timer);
  }, () => 0, autoCritical);
  return { ...controller, requests, errors, timers, current: () => states.at(-1) ?? initialAnalysisState };
}

test("incident analysis mode is on demand while default topology mode still schedules critical nodes", async () => {
  const room = controllerHarness(false);
  room.setTopology(ready());
  assert.equal(room.timers.size, 0);
  const done = room.run("blast_radius", incident.seedNodeIds);
  assert.equal(room.requests.length, 1);
  assert.equal(room.requests[0].environmentId, incident.environmentId);
  assert.equal(room.requests[0].kind, "blast_radius");
  assert.deepEqual(room.requests[0].seeds, incident.seedNodeIds);
  room.requests[0].resolve(slot.result);
  assert.equal(await done, true);
  assert.equal(incidentImpactView(incident, ready(), room.current().slots.blast_radius).impacted, 1);
  room.setTopology(ready({ graph: { ...graph, revision: 4 } }));
  assert.equal(room.timers.size, 0);
  assert.equal(room.requests.length, 1);
  assert.equal(incidentImpactView(incident, ready({ graph: { ...graph, revision: 4 } }), room.current().slots.blast_radius).impacted, null);
  room.dispose();

  const topology = controllerHarness(undefined);
  topology.setTopology(ready());
  assert.equal(topology.timers.size, 1);
  const [timer, task] = [...topology.timers][0];
  topology.timers.delete(timer);
  task.callback();
  assert.equal(topology.requests[0].kind, "critical_nodes");
  topology.dispose();
  assert.equal(topology.requests[0].signal.aborted, true);
});

test("on-demand mode respects rate limiting without background analysis after the pause", async () => {
  const room = controllerHarness(false);
  room.setTopology(ready());
  const done = room.run("blast_radius", incident.seedNodeIds);
  room.requests[0].reject(new ApiError("TOO_MANY_REQUESTS", "Limited", 429));
  assert.equal(await done, false);
  assert.equal(room.current().rateLimited, true);
  assert.equal(await room.run("blast_radius", incident.seedNodeIds), false);
  assert.equal(room.timers.size, 1);
  const [timer, task] = [...room.timers][0];
  assert.equal(task.delay, 60_000);
  room.timers.delete(timer);
  task.callback();
  assert.equal(room.current().rateLimited, false);
  assert.equal(room.timers.size, 0);
  assert.equal(room.requests.length, 1);
  room.dispose();
});

test("on-demand analysis cancels the previous revision and ignores its late answer", async () => {
  const room = controllerHarness(false);
  room.setTopology(ready());
  const old = room.run("blast_radius", incident.seedNodeIds);
  const next = ready({ generation: 2, graph: { ...graph, revision: 4 } });
  room.setTopology(next);
  assert.equal(room.requests[0].signal.aborted, true);
  const current = room.run("blast_radius", incident.seedNodeIds);
  room.requests[1].resolve({ ...slot.result, topologyRevision: "epoch:4" });
  assert.equal(await current, true);
  room.requests[0].resolve(slot.result);
  assert.equal(await old, false);
  assert.equal(room.current().slots.blast_radius.result.topologyRevision, "epoch:4");
  assert.equal(incidentImpactView(incident, next, room.current().slots.blast_radius).impacted, 1);
  room.dispose();
});
