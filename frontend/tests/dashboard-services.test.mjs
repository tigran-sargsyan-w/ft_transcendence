import test from "node:test";
import assert from "node:assert/strict";
import { dashboardServiceView, serviceHealthFilter } from "../src/features/dashboard/service-state.ts";
import { adoptTopologySnapshot, applyTopologyDelta } from "../src/features/topology/state.ts";
import { initialTopologySubscription } from "../src/features/topology/subscription.ts";

const node = (id, status, kind = "service") => ({ id, label: id, status, kind });
const graph = (nodes = [node("api", "healthy"), node("db", "down"), node("web", "degraded"), node("net", "down", "network")]) => adoptTopologySnapshot({
  schemaVersion: 1, environmentId: "env", epoch: "e", revision: 1, capturedAt: "2026-12-08T12:00:00Z", nodes, edges: [],
});
const ready = (changes = {}) => ({ phase: "ready", generation: 1, graph: graph(), collectorStatus: { stale: false, since: null }, error: null, ...changes });

test("dashboard service counts exclude infrastructure nodes and distinguish degraded from down", () => {
  const view = dashboardServiceView(ready());
  assert.equal(view.total, 3);
  assert.equal(view.down, 1);
  assert.equal(view.counts.degraded, 1);
  assert.equal(view.notice.current, true);
  assert.deepEqual(view.services.map((n) => n.id), ["db", "web", "api"]);
});

test("missing topology is unavailable, not zero", () => {
  const view = dashboardServiceView(initialTopologySubscription);
  assert.equal(view.total, null);
  assert.equal(view.down, null);
  assert.equal(view.counts, null);
  assert.match(view.emptyMessage, /Waiting/);
});

test("an authoritative empty topology has zero counts", () => {
  const view = dashboardServiceView(ready({ graph: graph([]) }));
  assert.equal(view.total, 0);
  assert.equal(view.down, 0);
  assert.match(view.emptyMessage, /current topology/);
});

test("disconnect and stale collector retain only explicitly last-known counts", () => {
  for (const changes of [{ phase: "disconnected" }, { collectorStatus: { stale: true, since: "2026-12-08T12:00:00Z" } }, { phase: "error", error: "FAILED" }]) {
    const view = dashboardServiceView(ready(changes));
    assert.equal(view.down, 1);
    assert.equal(view.notice.current, false);
    assert.match(view.notice.message, /last known/);
  }
});

test("live delta changes service counters without a new REST request", () => {
  const before = graph();
  const next = applyTopologyDelta(before, { epoch: "e", baseRevision: 1, revision: 2, operations: [{ op: "node.upsert", node: node("db", "healthy") }] });
  assert.equal(next.kind, "applied");
  assert.equal(dashboardServiceView(ready({ graph: next.state })).down, 0);
});

test("All restores the full service list and does not change totals", () => {
  const { services, counts } = dashboardServiceView(ready());
  assert.deepEqual(serviceHealthFilter(services, counts, "down").visible.map((n) => n.id), ["db"]);
  const all = serviceHealthFilter(services, counts, null);
  assert.deepEqual(all.visible, services);
  assert.deepEqual(all.filters[0], { status: null, count: 3 });
});

test("zero-match active filter remains available for an explicit reset", () => {
  const { services, counts } = dashboardServiceView(ready({ graph: graph([node("db", "healthy")]) }));
  const filtered = serviceHealthFilter(services, counts, "down");
  assert.deepEqual(filtered.visible, []);
  assert.deepEqual(filtered.filters.find((f) => f.status === "down"), { status: "down", count: 0 });
});
