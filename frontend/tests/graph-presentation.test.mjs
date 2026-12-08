import test from "node:test";
import assert from "node:assert/strict";
import { defaultIncidentGraphMode, findVisibleNode, graphForMode, hiddenGraphNodes, incidentNodeRole,
  nodeConnections, nodeKindLabels, shortNodeLabel, GRAPH_NODE_WIDTH, GRAPH_NODE_HEIGHT } from "../src/features/topology/graph-presentation.ts";

const node = (id, kind, label = id) => ({ id, kind, label, status: "healthy" });
const edge = (id, source, target, kind) => ({ id, source, target, kind });
const full = {
  environmentId: "env-dev", revision: 3,
  nodes: [node("api", "service"), node("db", "service"), node("volume", "volume"),
    node("network", "network"), node("host", "host"), node("external", "external")],
  edges: [edge("api-db", "api", "db", "depends_on"), edge("db-volume", "db", "volume", "mounts"),
    edge("api-network", "api", "network", "connects_to"), edge("db-host", "db", "host", "runs_on"),
    edge("api-external", "api", "external", "exposes"), edge("api-db-network", "api", "db", "connects_to")],
};
const blast = { seedNodeIds: ["volume"], affectedNodeIds: ["volume", "db", "api", "network"],
  affectedEdgeIds: ["db-volume", "api-db"], depthByNodeId: { volume: 0, db: 1, api: 2, network: 1 } };

test("both graph modes preserve the authoritative graph and stable IDs without inventing edges", () => {
  const before = structuredClone(full);
  const services = graphForMode(full, "services");
  assert.deepEqual(services.nodes.map((item) => item.id), ["api", "db"]);
  assert.deepEqual(services.edges.map((item) => item.id), ["api-db"]);
  assert.equal(services.environmentId, full.environmentId);
  assert.equal(services.revision, full.revision);
  assert.equal(graphForMode(full, "full"), full);
  assert.deepEqual(full, before);
  assert.equal(graphForMode(null, "services"), null);
  assert.equal(graphForMode(null, "full"), null);
});

test("incident defaults to Services only when every known origin is a service", () => {
  assert.equal(defaultIncidentGraphMode(full, ["api", "db"]), "services");
  for (const id of ["volume", "network", "host", "external", "removed"]) {
    assert.equal(defaultIncidentGraphMode(full, ["api", id]), "full");
  }
  assert.equal(defaultIncidentGraphMode(null, ["volume"]), "services");
});

test("selection follows stable IDs across updated snapshots but never selects hidden or removed nodes", () => {
  const selected = findVisibleNode(full, "volume");
  assert.equal(selected, full.nodes[2]);
  assert.equal(findVisibleNode(graphForMode(full, "services"), selected.id), undefined);
  const changed = { ...full, nodes: full.nodes.map((item) => item.id === "volume" ? { ...item, status: "down" } : item) };
  assert.equal(findVisibleNode(changed, selected.id).status, "down");
  assert.equal(findVisibleNode({ ...full, nodes: full.nodes.filter((item) => item.id !== selected.id) }, selected.id), undefined);
  assert.equal(findVisibleNode(null, selected.id), undefined);
});

test("hidden counts refer only to existing nodes omitted by the projection and do not double count", () => {
  const services = graphForMode(full, "services");
  assert.equal(hiddenGraphNodes(full, services, ["volume", "volume", "removed"]), 1);
  assert.equal(hiddenGraphNodes(full, services, blast.affectedNodeIds.filter((id) => !blast.seedNodeIds.includes(id))), 1);
  assert.equal(hiddenGraphNodes(full, full, blast.affectedNodeIds), 0);
  assert.equal(hiddenGraphNodes(null, null, ["volume"]), 0);
});

test("incident origin is recorded independently of analysis and other roles require a supplied current result", () => {
  assert.equal(incidentNodeRole("volume", blast.seedNodeIds), "Origin");
  assert.equal(incidentNodeRole("api", blast.seedNodeIds), "Not assessed");
  assert.equal(incidentNodeRole("volume", blast.seedNodeIds, blast), "Origin");
  assert.equal(incidentNodeRole("api", blast.seedNodeIds, blast), "Potentially impacted");
  assert.equal(incidentNodeRole("host", blast.seedNodeIds, blast), "Unaffected");
  assert.equal(incidentNodeRole("api", blast.seedNodeIds, undefined), "Not assessed");
});

test("node details keep incoming and outgoing edges distinct including different kinds between the same endpoints", () => {
  const db = nodeConnections(full, "db");
  assert.deepEqual(db.outgoing.map(({ kind, node: item }) => [kind, item.id]), [["mounts", "volume"], ["runs_on", "host"]]);
  assert.deepEqual(db.incoming.map(({ kind, node: item }) => [kind, item.id]), [["depends_on", "api"], ["connects_to", "api"]]);
  assert.equal(nodeConnections(full, "volume").incoming[0].node.id, "db");
  assert.deepEqual(nodeConnections(full, "removed"), { incoming: [], outgoing: [] });
});

test("short labels keep both ends without splitting Unicode and do not modify node identity", () => {
  assert.equal(shortNodeLabel("backend"), "backend");
  const label = "32f709cc5054873af456a4124eb0529dc1bbde484559bfab9b5bd2ab1db22f36";
  assert.equal(shortNodeLabel(label), `${label.slice(0, 14)}…${label.slice(-9)}`);
  const unicode = "😀".repeat(30);
  const shortened = shortNodeLabel(unicode);
  assert.equal(Array.from(shortened).length, 24);
  assert.equal(shortened, `${"😀".repeat(14)}…${"😀".repeat(9)}`);
  assert.equal(label.length, 64);
});

test("every supported node kind has its own visible name and shared fixed dimensions are positive", () => {
  assert.deepEqual(Object.keys(nodeKindLabels).sort(), ["external", "host", "network", "service", "volume"]);
  assert.equal(new Set(Object.values(nodeKindLabels)).size, 5);
  assert.equal(GRAPH_NODE_WIDTH, 184);
  assert.equal(GRAPH_NODE_HEIGHT, 64);
});
