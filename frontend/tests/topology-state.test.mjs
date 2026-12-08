import test from "node:test";
import assert from "node:assert/strict";
import { adoptTopologySnapshot, applyTopologyDelta, topologyRevisionOf } from "../src/features/topology/state.ts";

const node = (id, status = "healthy") => ({ id, kind: "service", label: id, status });
const edge = (source, target) => ({ id: `${source}-${target}`, source, target, kind: "depends_on" });
const time = "2026-12-05T09:00:00.000Z";
const snapshot = (changes = {}) => ({
  schemaVersion: 1, environmentId: "env_local_compose", capturedAt: time,
  epoch: "epoch-a", revision: 10, nodes: [node("a"), node("b")], edges: [edge("a", "b")], ...changes,
});
const initial = () => adoptTopologySnapshot(snapshot());
const delta = (operations, changes = {}) => ({ epoch: "epoch-a", baseRevision: 10, revision: 11, operations, ...changes });

test("adopts authoritative snapshots and preserves the exact snapshot timestamp", () => {
  const state = initial();
  assert.equal(topologyRevisionOf(state), "epoch-a:10");
  assert.equal(state.lastSnapshotCapturedAt, time);
  assert.equal("capturedAt" in state, false);
  assert.deepEqual(state.nodes, snapshot().nodes);
});

test("accepts a new epoch with a lower revision and replaces the whole graph", () => {
  const state = adoptTopologySnapshot(snapshot({ epoch: "epoch-b", revision: 1, nodes: [], edges: [] }));
  assert.equal(topologyRevisionOf(state), "epoch-b:1");
  assert.deepEqual(state.nodes, []);
  assert.deepEqual(state.edges, []);
});

test("applies node status updates without changing the prior graph", () => {
  const state = initial();
  const before = structuredClone(state);
  const result = applyTopologyDelta(state, delta([{ op: "node.upsert", node: node("a", "down") }]));
  assert.equal(result.kind, "applied");
  assert.equal(result.state.nodes[0].status, "down");
  assert.equal(topologyRevisionOf(result.state), "epoch-a:11");
  assert.equal(result.state.lastSnapshotCapturedAt, time);
  assert.deepEqual(state, before);
});

test("applies mixed removals and additions with stable sorted ids", () => {
  const result = applyTopologyDelta(initial(), delta([
    { op: "edge.remove", id: "a-b" }, { op: "node.remove", id: "b" },
    { op: "node.upsert", node: node("z") }, { op: "node.upsert", node: node("0") },
    { op: "edge.upsert", edge: edge("a", "z") }, { op: "edge.upsert", edge: edge("0", "a") },
  ]));
  assert.equal(result.kind, "applied");
  assert.deepEqual(result.state.nodes.map((n) => n.id), ["0", "a", "z"]);
  assert.deepEqual(result.state.edges.map((e) => e.id), ["0-a", "a-z"]);
});

test("rejects missed, duplicate, wrong epoch and nonconsecutive deltas", () => {
  for (const changes of [{ baseRevision: 12, revision: 13 }, { baseRevision: 9, revision: 10 }, { epoch: "epoch-b" }, { revision: 12 }]) {
    assert.deepEqual(applyTopologyDelta(initial(), delta([{ op: "node.upsert", node: node("c") }], changes)), { kind: "resync", reason: "revision_mismatch" });
  }
});

test("rejects a dangling edge atomically even after a valid prior operation", () => {
  const state = initial();
  const before = structuredClone(state);
  const result = applyTopologyDelta(state, delta([{ op: "node.upsert", node: node("c") }, { op: "edge.upsert", edge: edge("c", "missing") }]));
  assert.deepEqual(result, { kind: "resync", reason: "invalid_graph" });
  assert.deepEqual(state, before);
});

test("rejects node removal with dangling edges and removal of unknown ids", () => {
  for (const op of [{ op: "node.remove", id: "a" }, { op: "node.remove", id: "missing" }, { op: "edge.remove", id: "missing" }]) {
    assert.deepEqual(applyTopologyDelta(initial(), delta([op])), { kind: "resync", reason: "invalid_graph" });
  }
});

test("supports consecutive deltas without inventing timestamps", () => {
  const first = applyTopologyDelta(initial(), delta([{ op: "node.upsert", node: node("c") }]));
  assert.equal(first.kind, "applied");
  const second = applyTopologyDelta(first.state, delta([{ op: "node.upsert", node: node("c", "unknown") }], { baseRevision: 11, revision: 12 }));
  assert.equal(second.kind, "applied");
  assert.equal(topologyRevisionOf(second.state), "epoch-a:12");
  assert.equal(second.state.lastSnapshotCapturedAt, time);
  assert.equal(second.state.nodes.find((n) => n.id === "c").status, "unknown");
});
