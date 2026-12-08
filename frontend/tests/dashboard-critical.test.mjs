import test from "node:test";
import assert from "node:assert/strict";
import { dashboardCriticalView } from "../src/features/dashboard/critical-state.ts";
import { initialAnalysisState } from "../src/features/topology/analysis-state.ts";

const time = "2026-12-08T12:00:00Z";
const graph = { schemaVersion: 1, environmentId: "env", epoch: "e", revision: 1, lastSnapshotCapturedAt: time,
  nodes: ["a", "b", "c", "d"].map((id) => ({ id, label: id, kind: "service", status: "healthy" })), edges: [] };
const ready = (changes = {}) => ({ phase: "ready", generation: 1, graph, collectorStatus: { stale: false, since: null }, error: null, ...changes });
const blank = initialAnalysisState.slots.critical_nodes;
const slot = (changes = {}) => ({ ...blank, generation: 1, result: { environmentId: "env", topologyRevision: "e:1", analyzedAt: time, freshness: "current", results: {
  criticalNodes: { nodes: [{ nodeId: "d", score: .1, reasons: [] }, { nodeId: "c", score: .8, reasons: ["structural_role"] }, { nodeId: "b", score: .8, reasons: [] }, { nodeId: "a", score: .9, reasons: [] }] },
} }, ...changes });
const view = (value, topology = ready(), limited = false) => dashboardCriticalView(value, topology, limited);

test("current critical results are ranked deterministically without mutating server rows", () => {
  const value = slot();
  const before = structuredClone(value);
  const result = view(value);
  assert.deepEqual(result.top3.map((r) => r.id), ["a", "b", "c"]);
  assert.equal(result.freshness, "current");
  assert.equal(result.revision, "e:1");
  assert.deepEqual(value, before);
});

test("no result is not a successful empty analysis", () => {
  assert.equal(view(blank).top3, undefined);
  assert.match(view(blank).notice, /No analysis/);
  const value = slot();
  value.result.results.criticalNodes.nodes = [];
  assert.deepEqual(view(value).top3, []);
});

test("revision, environment, reconnect generation and collector staleness hide obsolete rankings", () => {
  for (const state of [ready({ graph: { ...graph, revision: 2 } }), ready({ graph: { ...graph, environmentId: "other" } }), ready({ generation: 2 }), ready({ phase: "disconnected" }), ready({ collectorStatus: { stale: true, since: time } })]) {
    assert.equal(view(slot(), state).top3, undefined);
    assert.equal(view(slot(), state).freshness, "stale");
  }
});

test("unverifiable response never displays scores", () => {
  const value = slot();
  value.result.freshness = "unverifiable";
  assert.equal(view(value).top3, undefined);
  assert.match(view(value).notice, /Unverifiable/);
});

test("pending, error and rate-limit states are explicit and cannot send invalid refreshes", () => {
  assert.equal(view(slot({ pending: true })).top3, undefined);
  assert.equal(view(slot({ pending: true })).canRun, false);
  assert.equal(view(slot({ error: "ENGINE_UNAVAILABLE" })).top3, undefined);
  assert.match(view(slot({ error: "ENGINE_UNAVAILABLE" })).notice, /ENGINE_UNAVAILABLE/);
  assert.equal(view(blank, ready(), true).canRun, false);
  assert.equal(view(blank, ready({ phase: "disconnected" })).canRun, false);
  assert.equal(view(blank).canRun, true);
});
