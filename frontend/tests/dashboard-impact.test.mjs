import test from "node:test";
import assert from "node:assert/strict";
import { dashboardImpactView } from "../src/features/dashboard/impact-state.ts";
import { initialAnalysisState } from "../src/features/topology/analysis-state.ts";

const time = "2026-12-08T12:00:00Z";
const node = (id, kind = "service") => ({ id, kind, label: id, status: "healthy" });
const graph = { schemaVersion: 1, environmentId: "env", epoch: "e", revision: 1, lastSnapshotCapturedAt: time,
  nodes: [node("api"), node("db"), node("web"), node("net", "network")], edges: [] };
const topology = (changes = {}) => ({ phase: "ready", generation: 1, graph, collectorStatus: { stale: false, since: null }, error: null, ...changes });
const incident = (id, changes = {}) => ({ id, title: id, status: "open", environmentId: "env", seedNodeIds: ["db"], ...changes });
const a = incident("a"), b = incident("b"), c = incident("c", { status: "investigating", seedNodeIds: ["api"] }), d = incident("d", { status: "resolved" });
const list = (incidents = [a, b, c, d], phase = "ready") => ({ incidents, phase, error: phase === "error" ? "Network error" : null });
const blank = initialAnalysisState.slots.blast_radius;
const slot = (changes = {}) => ({ ...blank, generation: 1, seeds: ["db"], result: {
  environmentId: "env", topologyRevision: "e:1", analyzedAt: time, freshness: "current", results: { blastRadius: {
    seedNodeIds: ["db"], affectedNodeIds: ["db", "api", "net"], affectedEdgeIds: [], depthByNodeId: { db: 0, api: 1, net: 1 },
  } },
}, ...changes });
const view = (overrides = {}) => {
  const { incidents = list(), selected = "a", requested = "a", state = topology(), result = slot(), limited = false, previousSlot = blank } = overrides;
  const request = requested === null ? null : { incidentId: requested, previousSlot };
  return dashboardImpactView(incidents, selected, request, state, result, limited);
};

test("selector includes open and investigating incidents but never resolved incidents", () => {
  assert.deepEqual(view().options.map((i) => i.id), ["a", "b", "c"]);
  assert.equal(view({ selected: "d" }).selected, undefined);
  assert.equal(view({ selected: "d" }).canRun, false);
});

test("selection never runs analysis or defaults to an arbitrary incident", () => {
  assert.equal(view({ selected: "" }).impacted, null);
  assert.equal(view({ selected: "" }).canRun, false);
  const selected = view({ requested: null, result: blank });
  assert.equal(selected.impacted, null);
  assert.equal(selected.canRun, true);
  assert.match(selected.notice, /Run blast radius/);
});

test("current impact counts only affected services and excludes origins and infrastructure nodes", () => {
  const result = view();
  assert.equal(result.impacted, 1);
  assert.deepEqual(result.seedLabels, ["db"]);
  assert.equal(result.resultFreshness, "current");
});

test("valid current zero is distinct from absence of an analysis", () => {
  const result = slot();
  result.result.results.blastRadius.affectedNodeIds = ["db"];
  result.result.results.blastRadius.depthByNodeId = { db: 0 };
  assert.equal(view({ result }).impacted, 0);
  assert.equal(view({ result: blank }).impacted, null);
});

test("a different selected incident cannot inherit another incident's result even with identical origins", () => {
  const other = view({ selected: "b" });
  assert.equal(other.impacted, null);
  assert.equal(other.result, null);
  assert.equal(other.resultFreshness, null);
  assert.equal(other.canRun, true);
});

test("a run rejected before starting cannot relabel a previous analysis with identical origins", () => {
  const previous = slot();
  for (const result of [previous, { ...previous }]) {
    const rejected = view({ selected: "b", requested: "b", previousSlot: previous, result });
    assert.equal(rejected.impacted, null);
    assert.equal(rejected.result, null);
  }
  const next = view({ selected: "b", requested: "b", previousSlot: previous, result: slot() });
  assert.equal(next.impacted, 1);
});

test("wrong seeds cannot show impact for the selected incident", () => {
  assert.equal(view({ selected: "c", requested: "c" }).impacted, null);
});

test("missing incident snapshot and empty list are distinct, and stale snapshots cannot start analysis", () => {
  const missing = view({ incidents: list(null, "loading") });
  assert.equal(missing.impacted, null);
  assert.equal(missing.canRun, false);
  assert.match(missing.notice, /Waiting/);
  const empty = view({ incidents: list([]) });
  assert.equal(empty.selected, undefined);
  assert.match(empty.notice, /No active/);
  for (const phase of ["error", "refreshing"]) {
    const stale = view({ incidents: list([a], phase) });
    assert.equal(stale.impacted, null);
    assert.equal(stale.canRun, false);
  }
});

test("resolution after refresh removes selection without assigning another incident", () => {
  const resolved = view({ incidents: list([{ ...a, status: "resolved" }, b]) });
  assert.equal(resolved.selected, undefined);
  assert.equal(resolved.impacted, null);
  assert.equal(resolved.canRun, false);
});

test("revision, reconnect and collector staleness invalidate findings", () => {
  for (const state of [topology({ graph: { ...graph, revision: 2 } }), topology({ generation: 2 }), topology({ phase: "disconnected" }), topology({ collectorStatus: { stale: true, since: time } })]) {
    const invalid = view({ state });
    assert.equal(invalid.impacted, null);
    assert.equal(invalid.resultFreshness, "stale");
  }
});

test("missing origins and other environments block a new analysis without changing recorded seeds", () => {
  const missing = view({ state: topology({ graph: { ...graph, nodes: graph.nodes.filter((n) => n.id !== "db") } }) });
  assert.equal(missing.canRun, false);
  assert.equal(missing.impacted, null);
  assert.match(missing.notice, /Origin nodes no longer present/);
  assert.deepEqual(missing.seedLabels, ["db"]);
  const other = view({ state: topology({ graph: { ...graph, environmentId: "other" } }) });
  assert.equal(other.canRun, false);
  assert.match(other.notice, /different environment/);
});

test("pending, rejected and rate-limited runs are not displayed as zero or current", () => {
  const pending = view({ result: slot({ pending: true }) });
  assert.equal(pending.canRun, false);
  assert.equal(pending.impacted, null);
  assert.match(view({ selected: "b", result: slot({ pending: true }) }).notice, /previous blast radius/);
  const failed = view({ result: slot({ error: "ENGINE_UNAVAILABLE" }) });
  assert.equal(failed.impacted, null);
  assert.match(failed.notice, /ENGINE_UNAVAILABLE/);
  assert.equal(view({ limited: true }).canRun, false);
});

test("unverifiable and invalid seed sets cannot yield impact", () => {
  const result = slot();
  result.result.freshness = "unverifiable";
  assert.equal(view({ result }).impacted, null);
  for (const seeds of [[], ["db", "db"], Array.from({ length: 51 }, (_, i) => String(i))]) {
    const invalid = view({ incidents: list([incident("a", { seedNodeIds: seeds })]) });
    assert.equal(invalid.canRun, false);
    assert.equal(invalid.impacted, null);
  }
});
