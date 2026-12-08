import test from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../src/services/api.ts";
import { readAnalysisResponse, requestAnalysis } from "../src/features/topology/analysis-api.ts";
import { analysisFreshness, analysisMatchesGraph, createAnalysisController, currentCriticalNodes, currentImpactedServices, initialAnalysisState } from "../src/features/topology/analysis-state.ts";
import { adoptTopologySnapshot } from "../src/features/topology/state.ts";

const time = "2026-12-05T09:00:00.000Z";
const node = (id, kind = "service") => ({ id, kind, label: id, status: "healthy" });
const graph = (revision = 1, epoch = "epoch-a", environmentId = "env_local_compose") => adoptTopologySnapshot({
  schemaVersion: 1, environmentId, capturedAt: time, epoch, revision,
  nodes: [node("api"), node("db"), node("host", "host")],
  edges: [{ id: "ab", source: "api", target: "db", kind: "depends_on" }, { id: "ah", source: "api", target: "host", kind: "runs_on" }],
});
const ready = (revision = 1, changes = {}) => ({ phase: "ready", generation: 1, graph: graph(revision), collectorStatus: { stale: false, since: null }, error: null, ...changes });
const response = (kind, changes = {}) => ({ environmentId: "env_local_compose", topologyRevision: "epoch-a:1", analyzedAt: time, freshness: "current", results: {
  ...(kind === "critical_nodes" ? { criticalNodes: { nodes: [{ nodeId: "api", score: 0, reasons: [] }, { nodeId: "db", score: 0.4, reasons: ["future_reason"] }] } } : {}),
  ...(kind === "blast_radius" ? { blastRadius: { seedNodeIds: ["db"], affectedNodeIds: ["db", "api"], affectedEdgeIds: ["ab"], depthByNodeId: { db: 0, api: 1 } } } : {}),
  ...(kind === "attack_paths" ? { attackPaths: { seedNodeIds: ["api"], paths: [{ nodeIds: ["api", "db"], edgeIds: ["ab"], score: 0.5 }] } } : {}),
}, ...changes });
const resultSlot = (result, changes = {}) => ({ pending: false, result, obsolete: false, generation: 1, error: null, seeds: [], ...changes });

// Deterministic clock and deliberately non-cooperative requests: late resolves
// after abort must not overwrite newer state even if the transport ignores abort.
function harness() {
  let now = 0;
  let nextTimer = 0;
  const timers = new Map(), requests = [], errors = [], states = [];
  const controller = createAnalysisController((environmentId, kind, seeds, signal) => new Promise((resolve, reject) => {
    requests.push({ environmentId, kind, seeds, signal, resolve, reject });
  }), (state) => states.push(state), (error) => errors.push(error), (callback, delay) => {
    const id = ++nextTimer;
    timers.set(id, { callback, at: now + delay });
    return () => timers.delete(id);
  }, () => now);
  function advance(ms) {
    const end = now + ms;
    while (true) {
      const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, timer] = next;
      now = timer.at; timers.delete(id); timer.callback();
    }
    now = end;
  }
  return { ...controller, requests, errors, states, timers, advance, get state() { return states.at(-1) ?? initialAnalysisState; } };
}
const flush = () => Promise.resolve();

test("reads all three Nest result contracts, preserving unknown reason codes and zero scores", () => {
  for (const [kind, seeds] of [["critical_nodes", []], ["blast_radius", ["db"]], ["attack_paths", ["api"]]]) {
    assert.deepEqual(readAnalysisResponse(kind, response(kind), seeds), response(kind));
  }
  const empty = response("attack_paths", { results: { attackPaths: { seedNodeIds: ["api"], paths: [] } } });
  assert.deepEqual(readAnalysisResponse("attack_paths", empty, ["api"]), empty);
});

test("rejects malformed, missing or duplicate critical-node results instead of interpreting them as empty", () => {
  const kind = "critical_nodes";
  for (const changes of [{ freshness: "unknown" }, { environmentId: "" }, { topologyRevision: "" }, { analyzedAt: "invalid" }, { results: {} }, { results: { criticalNodes: { nodes: [{ nodeId: "api", score: -1, reasons: [] }] } } }, { results: { criticalNodes: { nodes: [{ nodeId: "api", score: 0, reasons: [null] }] } } }, { results: { criticalNodes: { nodes: [{ nodeId: "api", score: 1, reasons: [] }, { nodeId: "api", score: 0, reasons: [] }] } } }]) {
    assert.equal(readAnalysisResponse(kind, response(kind, changes), []), null);
  }
});

test("checks seed identity, blast depths, path shape and starting node", () => {
  const blast = response("blast_radius").results.blastRadius;
  const attack = response("attack_paths").results.attackPaths;
  assert.equal(readAnalysisResponse("blast_radius", response("blast_radius"), ["api"]), null);
  for (const changes of [{ affectedNodeIds: ["api"] }, { depthByNodeId: { db: 0, api: -1 } }, { depthByNodeId: { db: 1, api: 1 } }, { affectedEdgeIds: ["ab", "ab"] }]) {
    assert.equal(readAnalysisResponse("blast_radius", response("blast_radius", { results: { blastRadius: { ...blast, ...changes } } }), ["db"]), null);
  }
  for (const path of [{ nodeIds: ["db", "api"], edgeIds: ["ab"], score: 0.5 }, { nodeIds: ["api", "db"], edgeIds: [], score: 0.5 }, { nodeIds: ["api", "db", "api"], edgeIds: ["ab", "ba"], score: 1 }]) {
    assert.equal(readAnalysisResponse("attack_paths", response("attack_paths", { results: { attackPaths: { ...attack, paths: [path] } } }), ["api"]), null);
  }
});

test("calls the existing authenticated API with encoded environment and correct body for each analysis", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const body = JSON.parse(options.body); calls.push({ url, options, body });
    const kind = body.analyses[0];
    return new Response(JSON.stringify({ data: response(kind, { environmentId: "env/a" }) }), { status: 200 });
  });
  const controller = new AbortController();
  for (const [kind, seeds] of [["critical_nodes", []], ["blast_radius", ["db"]], ["attack_paths", ["api"]]]) await requestAnalysis("env/a", kind, seeds, controller.signal);
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.url, "/api/v1/environments/env%2Fa/analyses");
    assert.equal(call.options.method, "POST");
    assert.equal(call.options.credentials, "include");
    assert.equal(call.options.headers.get("Content-Type"), "application/json");
  }
  assert.deepEqual(calls.map((call) => call.body), [{ analyses: ["critical_nodes"] }, { analyses: ["blast_radius"], seedNodeIds: ["db"] }, { analyses: ["attack_paths"], seedNodeIds: ["api"] }]);
  controller.abort();
  assert.equal(calls[0].options.signal.aborted, true);
});

test("rejects a wrong-environment success and preserves backend error codes", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ data: response("critical_nodes", { environmentId: "other" }) }), { status: 200 }));
  await assert.rejects(requestAnalysis("env_local_compose", "critical_nodes", [], new AbortController().signal), { code: "INVALID_ANALYSIS_RESPONSE" });
  fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ error: { code: "GRAPH_ENGINE_FAILURE", message: "Failed" } }), { status: 502 }));
  await assert.rejects(requestAnalysis("env_local_compose", "critical_nodes", [], new AbortController().signal), { code: "GRAPH_ENGINE_FAILURE", status: 502 });
});

test("only current matching results drive scores and impacted counters; zero is distinct from unavailable", () => {
  const critical = resultSlot(response("critical_nodes"));
  const blast = resultSlot(response("blast_radius"));
  assert.equal(currentCriticalNodes(critical, ready())[0].score, 0);
  assert.equal(currentImpactedServices(blast, ready()), 1);
  for (const topology of [ready(2), ready(1, { phase: "disconnected" }), ready(1, { collectorStatus: { stale: true, since: time } }), ready(1, { graph: graph(1, "epoch-b") }), ready(1, { graph: graph(1, "epoch-a", "other") })]) {
    assert.equal(analysisFreshness(blast, topology), "stale");
    assert.equal(currentImpactedServices(blast, topology), null);
    assert.equal(currentCriticalNodes(critical, topology), undefined);
  }
  const empty = resultSlot(response("blast_radius", { results: { blastRadius: { seedNodeIds: ["db"], affectedNodeIds: ["db"], affectedEdgeIds: [], depthByNodeId: { db: 0 } } } }));
  assert.equal(currentImpactedServices(empty, ready()), 0);
  for (const freshness of ["stale", "unverifiable"]) {
    const unavailable = { ...empty, result: { ...empty.result, freshness } };
    assert.equal(analysisFreshness(unavailable, ready()), freshness);
    assert.equal(currentImpactedServices(unavailable, ready()), null);
  }
});

test("checks current-result graph references and attack edge direction", () => {
  assert.equal(analysisMatchesGraph(response("attack_paths"), graph()), true);
  const attack = response("attack_paths");
  assert.equal(analysisMatchesGraph({ ...attack, results: { attackPaths: { seedNodeIds: ["api"], paths: [{ nodeIds: ["db", "api"], edgeIds: ["ab"], score: 0.5 }] } } }, graph()), false);
  assert.equal(analysisMatchesGraph(response("critical_nodes", { results: { criticalNodes: { nodes: [{ nodeId: "missing", score: 1, reasons: [] }] } } }), graph()), false);
});

test("rejects incomplete or wrongly directed blast traversals and non-attack edges", () => {
  const blast = response("blast_radius");
  assert.equal(analysisMatchesGraph(blast, graph()), true);
  for (const affectedEdgeIds of [[], ["ah"]]) {
    assert.equal(analysisMatchesGraph({ ...blast, results: { blastRadius: { ...blast.results.blastRadius, affectedEdgeIds } } }, graph()), false);
  }
  const attack = response("attack_paths", { results: { attackPaths: { seedNodeIds: ["api"], paths: [{ nodeIds: ["api", "host"], edgeIds: ["ah"], score: 0.5 }] } } });
  assert.equal(analysisMatchesGraph(attack, graph()), false);
});

test("auto-runs only on current topology, debounces revisions and limits critical request frequency", async () => {
  const h = harness();
  h.setTopology(ready(1, { phase: "syncing" })); h.advance(5000); assert.equal(h.requests.length, 0);
  h.setTopology(ready()); h.advance(499); assert.equal(h.requests.length, 0);
  h.setTopology(ready(2)); h.advance(500); assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].kind, "critical_nodes");
  h.requests[0].resolve(response("critical_nodes", { topologyRevision: "epoch-a:2" })); await flush();
  h.setTopology(ready(2)); h.advance(1000); assert.equal(h.requests.length, 1);
  h.setTopology(ready(3)); h.advance(3999); assert.equal(h.requests.length, 1);
  h.advance(1); assert.equal(h.requests.length, 2);
  h.dispose();
});

test("cancels revision-invalidated requests and ignores late replies instead of overwriting newer results", async () => {
  const h = harness(); h.setTopology(ready());
  const old = h.run("blast_radius", ["db"]);
  h.setTopology(ready(2)); assert.equal(h.requests[0].signal.aborted, true);
  const fresh = h.run("blast_radius", ["db"]);
  h.requests[1].resolve(response("blast_radius", { topologyRevision: "epoch-a:2" })); assert.equal(await fresh, true);
  h.requests[0].resolve(response("blast_radius")); assert.equal(await old, false);
  assert.equal(h.state.slots.blast_radius.result.topologyRevision, "epoch-a:2");
  assert.equal(currentImpactedServices(h.state.slots.blast_radius, ready(2)), 1);
  h.dispose();
});

test("a server response for a different revision never becomes current even if frontend catches up", async () => {
  const h = harness(); h.setTopology(ready());
  const p = h.run("blast_radius", ["db"]);
  h.requests[0].resolve(response("blast_radius", { topologyRevision: "epoch-a:2" })); await p;
  assert.equal(h.state.slots.blast_radius.obsolete, true);
  h.setTopology(ready(2));
  assert.equal(currentImpactedServices(h.state.slots.blast_radius, ready(2)), null);
  h.dispose();
});

test("disconnect invalidates old analysis even if the same revision returns; manual runs never auto-repeat", async () => {
  const h = harness(); h.setTopology(ready());
  const p = h.run("attack_paths", ["api"]);
  h.requests[0].resolve(response("attack_paths")); await p;
  h.setTopology(ready(1, { phase: "disconnected" }));
  h.setTopology(ready());
  assert.equal(analysisFreshness(h.state.slots.attack_paths, ready()), "stale");
  h.advance(500); assert.equal(h.requests[1].kind, "critical_nodes");
  assert.equal(h.requests.filter((r) => r.kind === "attack_paths").length, 1);
  h.dispose();
});

test("requires valid seeds in the full graph, prevents duplicate concurrent requests and keeps requested seed identity", async () => {
  const h = harness(); h.setTopology(ready());
  for (const seeds of [[], ["missing"], ["db", "db"]]) assert.equal(await h.run("blast_radius", seeds), false);
  assert.equal(await h.run("critical_nodes", ["api"]), false);
  const seeds = ["host"];
  const p = h.run("blast_radius", seeds); seeds[0] = "db";
  assert.deepEqual(h.requests[0].seeds, ["host"]);
  assert.equal(await h.run("blast_radius", ["db"]), false);
  assert.deepEqual(h.state.slots.blast_radius.seeds, ["host"]);
  h.requests[0].reject(new ApiError("ANALYSIS_UNAVAILABLE", "unavailable", 503));
  assert.equal(await p, false);
  assert.equal(h.state.slots.blast_radius.error, "ANALYSIS_UNAVAILABLE");
  h.dispose();
});

test("handles 429 with a shared sixty-second pause and no automatic retry storm", async () => {
  const h = harness(); h.setTopology(ready()); h.advance(500);
  h.requests[0].reject(new ApiError("TOO_MANY_REQUESTS", "limited", 429)); await flush();
  assert.equal(h.state.rateLimited, true);
  assert.equal(await h.run("blast_radius", ["db"]), false);
  h.setTopology(ready(2)); h.advance(59999); assert.equal(h.requests.length, 1);
  h.advance(1); assert.equal(h.state.rateLimited, false);
  h.advance(500); assert.equal(h.requests.length, 2);
  h.dispose();
});

test("forwards authorization errors to the existing session handler and rejects unknown current references", async () => {
  const h = harness(); h.setTopology(ready());
  const p = h.run("critical_nodes", []);
  h.requests[0].resolve(response("critical_nodes", { results: { criticalNodes: { nodes: [{ nodeId: "missing", score: 1, reasons: [] }] } } }));
  assert.equal(await p, false);
  assert.equal(h.state.slots.critical_nodes.error, "INVALID_ANALYSIS_RESPONSE");
  const q = h.run("blast_radius", ["db"]);
  h.requests[1].reject(new ApiError("UNAUTHORIZED", "expired", 401)); await q;
  assert.equal(h.errors.at(-1).status, 401);
  h.dispose();
});

test("cleanup aborts every pending request, clears timers and ignores later rejection", async () => {
  const h = harness(); h.setTopology(ready());
  const p = h.run("blast_radius", ["db"]); const q = h.run("attack_paths", ["api"]);
  h.dispose();
  assert.equal(h.requests.every((r) => r.signal.aborted), true);
  assert.equal(h.timers.size, 0);
  const count = h.states.length;
  h.requests[0].resolve(response("blast_radius")); h.requests[1].reject(new Error("late"));
  assert.equal(await p, false); assert.equal(await q, false);
  h.advance(100000); assert.equal(h.states.length, count); assert.equal(h.errors.length, 0);
});

test("enforces the documented attack path response limits used by the UI", () => {
  const base = response("attack_paths");
  const valid = base.results.attackPaths.paths[0];
  for (const paths of [Array.from({ length: 21 }, () => valid), [{ nodeIds: ["api", "b", "c", "d", "e", "f", "g"], edgeIds: ["1", "2", "3", "4", "5", "6"], score: 0.1 }]]) {
    assert.equal(readAnalysisResponse("attack_paths", { ...base, results: { attackPaths: { seedNodeIds: ["api"], paths } } }, ["api"]), null);
  }
});

test("a recovery at the same revision invalidates results even without observing the intermediate outage", async () => {
  const h = harness(); h.setTopology(ready());
  const p = h.run("blast_radius", ["db"]);
  h.requests[0].resolve(response("blast_radius")); await p;
  const recovered = ready(1, { generation: 2 });
  assert.equal(analysisFreshness(h.state.slots.blast_radius, recovered), "stale");
  assert.equal(currentImpactedServices(h.state.slots.blast_radius, recovered), null);
  h.setTopology(recovered);
  assert.equal(h.state.slots.blast_radius.obsolete, true);
  h.advance(500);
  assert.equal(h.requests.at(-1).kind, "critical_nodes");
  h.dispose();
});

test("a same-revision resync cancels pending requests even if the intermediate state is batched away", async () => {
  const h = harness(); h.setTopology(ready());
  const old = h.run("attack_paths", ["api"]);
  h.setTopology(ready(1, { generation: 2 }));
  assert.equal(h.requests[0].signal.aborted, true);
  h.requests[0].resolve(response("attack_paths"));
  assert.equal(await old, false);
  h.dispose();
});
