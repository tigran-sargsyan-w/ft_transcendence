import test from "node:test";
import assert from "node:assert/strict";
import { buildServiceView, emptyServiceMessage, findSelectedService, topologyNotice } from "../src/features/topology/view-state.ts";
import { adoptTopologySnapshot, applyTopologyDelta } from "../src/features/topology/state.ts";
import { getDependencies, getIsUsedBy, getDownServices, getServiceDetails } from "../src/features/topology/utils.ts";
import { initialTopologySubscription } from "../src/features/topology/subscription.ts";

const time = "2026-12-05T09:00:00.000Z";
const node = (id, status, kind = "service", metadata) => ({ id, label: id, kind, status, metadata });
const edge = (source, target, kind = "depends_on") => ({ id: `${kind}:${source}>${target}`, source, target, kind });
const snapshot = (changes = {}) => ({
  schemaVersion: 1, environmentId: "env_local_compose", capturedAt: time,
  epoch: "epoch-a", revision: 1,
  nodes: [node("api", "healthy"), node("db", "down"), node("worker", "unknown"), node("net", "down", "network"), node("host", "healthy", "host")],
  edges: [edge("api", "db"), edge("api", "net", "connects_to"), edge("api", "host", "runs_on")],
  ...changes,
});
const graph = () => adoptTopologySnapshot(snapshot());
const ready = (changes = {}) => ({ phase: "ready", generation: 1, graph: graph(), collectorStatus: { stale: false, since: null }, error: null, ...changes });

test("distinguishes no snapshot from an authoritative empty topology", () => {
  assert.deepEqual(buildServiceView(null), { topology: null, services: [], counts: null });
  const empty = buildServiceView(adoptTopologySnapshot(snapshot({ nodes: [], edges: [] })));
  assert.equal(empty.topology.environmentId, "env_local_compose");
  assert.deepEqual(empty.services, []);
  assert.deepEqual(empty.counts, { compromised: 0, down: 0, degraded: 0, unknown: 0, healthy: 0 });
});

test("projects services and dependency edges without discarding full topology state", () => {
  const full = graph();
  const before = structuredClone(full);
  const view = buildServiceView(full);
  assert.deepEqual(view.topology.nodes.map((n) => n.id), ["api", "db", "worker"]);
  assert.deepEqual(view.topology.edges, [edge("api", "db")]);
  assert.deepEqual(view.services.map((n) => n.id), ["db", "worker", "api"]);
  assert.equal("capturedAt" in view.topology, false);
  assert.equal("lastSnapshotCapturedAt" in view.topology, false);
  assert.deepEqual(full, before);
});

test("counts only services and does not treat unknown or degraded as down", () => {
  const full = graph();
  const { counts } = buildServiceView(full);
  assert.deepEqual(counts, { compromised: 0, down: 1, degraded: 0, unknown: 1, healthy: 1 });
  assert.deepEqual(getDownServices(full).map((n) => n.id), ["db"]);
  const degraded = buildServiceView(adoptTopologySnapshot(snapshot({ nodes: [node("x", "degraded")], edges: [] })));
  assert.equal(degraded.counts.down, 0);
  assert.equal(degraded.counts.degraded, 1);
});

test("derives dependency labels in the contract's direction from the service graph", () => {
  const { topology } = buildServiceView(graph());
  assert.deepEqual(getDependencies(topology, "api"), ["db"]);
  assert.deepEqual(getIsUsedBy(topology, "db"), ["api"]);
  assert.deepEqual(getDependencies(topology, "db"), []);
  assert.deepEqual(getIsUsedBy(topology, "api"), []);
});

test("selected ID resolves to updated service details and counters after live changes", () => {
  const before = graph();
  const updated = applyTopologyDelta(before, { epoch: before.epoch, baseRevision: 1, revision: 2, operations: [
    { op: "node.upsert", node: node("api", "down", "service", { image: "api:v2", composeProject: "demo" }) },
    { op: "node.upsert", node: node("new", "healthy") },
  ] });
  assert.equal(updated.kind, "applied");
  const oldView = buildServiceView(before);
  const newView = buildServiceView(updated.state);
  assert.equal(findSelectedService(oldView.services, "api").status, "healthy");
  const selected = findSelectedService(newView.services, "api");
  assert.equal(selected.status, "down");
  assert.equal(getServiceDetails(selected).image, "api:v2");
  assert.equal(newView.counts.down, 2);
  assert.equal(newView.services.length, 4);
  assert.equal(updated.state.lastSnapshotCapturedAt, time);
});

test("a removed service cannot remain selected or contribute to dependencies/counters", () => {
  const before = graph();
  const result = applyTopologyDelta(before, { epoch: before.epoch, baseRevision: 1, revision: 2, operations: [
    { op: "edge.remove", id: edge("api", "db").id }, { op: "node.remove", id: "db" },
  ] });
  assert.equal(result.kind, "applied");
  const { topology, services, counts } = buildServiceView(result.state);
  assert.equal(findSelectedService(services, "db"), undefined);
  assert.equal(findSelectedService(services, undefined), undefined);
  assert.equal(findSelectedService(graph().nodes, "net"), undefined);
  assert.deepEqual(getDependencies(topology, "api"), []);
  assert.equal(counts.down, 0);
});

test("only exposes supported metadata strings, not mock roles or event history", () => {
  const real = getServiceDetails(node("api", "healthy", "service", { image: "api:v2", composeProject: "demo", role: "fake", lastEvent: "fake" }));
  assert.equal(real.image, "api:v2");
  assert.equal(real.composeProject, "demo");
  assert.equal("role" in real, false);
  assert.equal("lastEvent" in real, false);
  const missing = getServiceDetails(node("api", "healthy", "service", { image: 123, composeProject: "  " }));
  assert.equal(missing.image, undefined);
  assert.equal(missing.composeProject, undefined);
});

test("labels only synchronized non-stale data as live, retaining last known warnings", () => {
  assert.equal(topologyNotice(ready()).current, true);
  for (const phase of ["connecting", "syncing", "disconnected", "unavailable", "error"]) {
    const notice = topologyNotice(ready({ phase }));
    assert.equal(notice.current, false);
    assert.match(notice.message, /last known topology/);
  }
  const stale = topologyNotice(ready({ collectorStatus: { stale: true, since: time } }));
  assert.equal(stale.current, false);
  assert.match(stale.message, /Collector unavailable/);
  assert.equal(topologyNotice(ready({ collectorStatus: null })).current, false);
  assert.equal(topologyNotice(initialTopologySubscription).current, false);
  assert.doesNotMatch(topologyNotice(initialTopologySubscription).message, /last known/);
});

test("empty view distinguishes loading, unavailable, current empty and last known empty", () => {
  assert.match(emptyServiceMessage(initialTopologySubscription), /Waiting/);
  assert.match(emptyServiceMessage({ ...initialTopologySubscription, phase: "syncing" }), /Waiting/);
  assert.match(emptyServiceMessage({ ...initialTopologySubscription, phase: "unavailable" }), /unavailable/);
  const empty = adoptTopologySnapshot(snapshot({ nodes: [], edges: [] }));
  assert.match(emptyServiceMessage(ready({ graph: empty })), /current topology/);
  assert.match(emptyServiceMessage(ready({ graph: empty, phase: "disconnected" })), /last known topology/);
  assert.match(emptyServiceMessage(ready({ graph: empty, collectorStatus: { stale: true, since: time } })), /last known topology/);
});
