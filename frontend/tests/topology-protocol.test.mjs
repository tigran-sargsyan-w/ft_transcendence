import test from "node:test";
import assert from "node:assert/strict";
import { readTopologySnapshot, readTopologyDelta, readTopologyStatus } from "../src/features/topology/protocol.ts";

const time = "2026-12-05T09:00:00.000Z";
const node = (id) => ({ id, kind: "service", label: id, status: "healthy" });
const edge = { id: "ab", source: "a", target: "b", kind: "depends_on" };
const snapshot = {
  schemaVersion: 1, environmentId: "env_local_compose", capturedAt: time,
  epoch: "epoch-a", revision: 1, nodes: [node("a"), node("b")], edges: [edge],
};
const envelope = (event, payload) => ({ event, payload, timestamp: time });
const readSnapshot = (value) => readTopologySnapshot(envelope("topology:snapshot", value));
const readDelta = (value) => readTopologyDelta(envelope("topology:delta", value));
const delta = { epoch: "epoch-a", baseRevision: 1, revision: 2, operations: [{ op: "node.upsert", node: node("c") }] };

test("reads a live snapshot without requiring Graph Engine revision", () => {
  assert.deepEqual(readSnapshot(snapshot), snapshot);
  assert.deepEqual(readSnapshot({ ...snapshot, nodes: [], edges: [] }).nodes, []);
});

test("rejects malformed or wrong event envelopes", () => {
  for (const value of [null, [], {}, { event: "topology:delta", payload: snapshot, timestamp: time }, { event: "topology:snapshot", payload: snapshot }, { ...envelope("topology:snapshot", snapshot), timestamp: "invalid" }]) {
    assert.equal(readTopologySnapshot(value), null);
  }
});

test("rejects invalid snapshot metadata and revisions", () => {
  for (const changes of [{ schemaVersion: 2 }, { environmentId: "" }, { epoch: "" }, { revision: 0 }, { revision: 1.5 }, { revision: Number.MAX_SAFE_INTEGER + 1 }, { capturedAt: "yesterday" }, { nodes: null }]) {
    assert.equal(readSnapshot({ ...snapshot, ...changes }), null);
  }
});

test("rejects unknown node and edge enum values and malformed metadata", () => {
  for (const changes of [{ status: "offline" }, { kind: "container" }, { metadata: [] }, { id: "" }]) {
    assert.equal(readSnapshot({ ...snapshot, nodes: [{ ...node("a"), ...changes }, node("b")] }), null);
  }
  assert.equal(readSnapshot({ ...snapshot, edges: [{ ...edge, kind: "invalid" }] }), null);
});

test("rejects duplicate ids and dangling edges in snapshots", () => {
  assert.equal(readSnapshot({ ...snapshot, nodes: [node("a"), node("a")] }), null);
  assert.equal(readSnapshot({ ...snapshot, edges: [edge, edge] }), null);
  assert.equal(readSnapshot({ ...snapshot, nodes: [node("a")] }), null);
});

test("reads all four operations in server order", () => {
  const operations = [{ op: "edge.remove", id: "ab" }, { op: "node.remove", id: "b" }, { op: "node.upsert", node: node("c") }, { op: "edge.upsert", edge: { ...edge, target: "c" } }];
  assert.deepEqual(readDelta({ ...delta, operations }).operations, operations);
});

test("rejects empty or malformed deltas and nonconsecutive revisions", () => {
  for (const changes of [{ operations: [] }, { operations: [{ op: "unknown" }] }, { operations: [{ op: "node.remove", id: "" }] }, { operations: [{ op: "node.upsert", node: {} }] }, { operations: [{ op: "edge.upsert", edge: {} }] }, { revision: 3 }, { baseRevision: 0 }, { epoch: null }]) {
    assert.equal(readDelta({ ...delta, ...changes }), null);
  }
});

test("reads current and stale collector status but rejects inconsistent since", () => {
  const read = (value) => readTopologyStatus(envelope("topology:status", value));
  assert.deepEqual(read({ stale: false, since: null }), { stale: false, since: null });
  assert.deepEqual(read({ stale: true, since: time }), { stale: true, since: time });
  for (const value of [{ stale: true, since: null }, { stale: false, since: time }, { stale: "true", since: time }, { stale: true, since: "invalid" }]) assert.equal(read(value), null);
});
