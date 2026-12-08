import test from "node:test";
import assert from "node:assert/strict";
import { topologyToFlowElements } from "../src/features/topology/topologyToFlowElements.ts";

const node = (id, status = "healthy") => ({ id, label: id, kind: "service", status });
const edge = (source, target) => ({ id: `${source}>${target}`, source, target, kind: "depends_on" });
const graph = () => ({
  nodes: [node("db", "down"), node("api"), node("worker", "degraded"), node("cache", "unknown"), node("isolated")],
  edges: [edge("api", "db"), edge("worker", "api"), edge("api", "cache")],
});
const blast = () => ({
  seedNodeIds: ["db"],
  affectedNodeIds: ["db", "api", "worker"],
  affectedEdgeIds: ["api>db", "worker>api"],
  depthByNodeId: { db: 0, api: 1, worker: 2 },
});
const byId = (elements, id) => elements.find((element) => element.id === id);

test("renders a graph without snapshot metadata and preserves standard topology styling", () => {
  const input = graph();
  const { nodes, edges } = topologyToFlowElements(input);
  assert.deepEqual(nodes.map((n) => n.id), input.nodes.map((n) => n.id));
  assert.deepEqual(edges.map((e) => [e.id, e.source, e.target]), input.edges.map((e) => [e.id, e.source, e.target]));
  for (const n of nodes) {
    assert.equal(n.data.impact, undefined);
    assert.equal(n.data.status, byId(input.nodes, n.id).status);
    assert.ok(Number.isFinite(n.position.x) && Number.isFinite(n.position.y));
  }
  assert.equal(byId(edges, "api>db").animated, true);
  assert.equal(byId(edges, "api>db").style.stroke, "var(--health-down)");
  for (const id of ["worker>api", "api>cache"]) {
    assert.equal(byId(edges, id).animated, false);
    assert.equal(byId(edges, id).style.stroke, "var(--muted-foreground)");
  }
});

test("maps blast radius origins, impact depths and unaffected nodes without replacing health status", () => {
  const input = graph();
  const { nodes } = topologyToFlowElements(input, blast());
  assert.deepEqual(byId(nodes, "db").data.impact, { role: "origin", depth: 0 });
  assert.deepEqual(byId(nodes, "api").data.impact, { role: "impacted", depth: 1 });
  assert.deepEqual(byId(nodes, "worker").data.impact, { role: "impacted", depth: 2 });
  for (const id of ["cache", "isolated"]) {
    assert.deepEqual(byId(nodes, id).data.impact, { role: "unaffected" });
  }
  for (const n of nodes) assert.equal(n.data.status, byId(input.nodes, n.id).status);
});

test("highlights only analysis-affected edges, preserving IDs and direction", () => {
  const input = graph();
  const { edges } = topologyToFlowElements(input, blast());
  assert.deepEqual(edges.map((e) => [e.id, e.source, e.target]), input.edges.map((e) => [e.id, e.source, e.target]));
  for (const id of ["api>db", "worker>api"]) {
    const e = byId(edges, id);
    assert.equal(e.animated, true);
    assert.equal(e.style.stroke, "var(--health-degraded)");
    assert.equal(e.style.strokeWidth, 2.5);
    assert.equal(e.markerEnd.color, e.style.stroke);
  }
  const unaffected = byId(edges, "api>cache");
  assert.equal(unaffected.animated, false);
  assert.equal(unaffected.style.stroke, "var(--muted-foreground)");
  assert.equal(unaffected.style.strokeWidth, 1.5);
  assert.equal(unaffected.markerEnd.color, unaffected.style.stroke);
});

test("supports multiple origins including an isolated seed and a seed-only result", () => {
  const result = {
    seedNodeIds: ["cache", "isolated"],
    affectedNodeIds: ["cache", "isolated"],
    affectedEdgeIds: [],
    depthByNodeId: { cache: 0, isolated: 0 },
  };
  const input = { nodes: [node("cache"), node("isolated"), node("other")], edges: [] };
  const { nodes, edges } = topologyToFlowElements(input, result);
  for (const id of result.seedNodeIds) {
    assert.deepEqual(byId(nodes, id).data.impact, { role: "origin", depth: 0 });
  }
  assert.deepEqual(byId(nodes, "other").data.impact, { role: "unaffected" });
  assert.deepEqual(edges, []);
});

test("replacing or removing the overlay does not retain previous impact roles or edge styles", () => {
  const input = graph();
  const before = topologyToFlowElements(input);
  const first = topologyToFlowElements(input, blast());
  const second = topologyToFlowElements(input, {
    seedNodeIds: ["isolated"], affectedNodeIds: ["isolated"], affectedEdgeIds: [], depthByNodeId: { isolated: 0 },
  });
  assert.equal(byId(first.nodes, "db").data.impact.role, "origin");
  assert.equal(byId(second.nodes, "db").data.impact.role, "unaffected");
  assert.equal(byId(second.nodes, "isolated").data.impact.role, "origin");
  assert.ok(second.edges.every((e) => !e.animated));
  assert.deepEqual(topologyToFlowElements(input), before);
});

test("handles empty and isolated graphs without mutating graph or analysis inputs", () => {
  assert.deepEqual(topologyToFlowElements({ nodes: [], edges: [] }), { nodes: [], edges: [] });
  const input = graph();
  const result = blast();
  const originalInput = structuredClone(input);
  const originalResult = structuredClone(result);
  topologyToFlowElements(input, result);
  assert.deepEqual(input, originalInput);
  assert.deepEqual(result, originalResult);
  const isolated = topologyToFlowElements({ nodes: [node("a"), node("b")], edges: [] });
  assert.equal(isolated.nodes.length, 2);
  assert.notDeepEqual(isolated.nodes[0].position, isolated.nodes[1].position);
  assert.ok(isolated.nodes.every((n) => Number.isFinite(n.position.x) && Number.isFinite(n.position.y)));
});
