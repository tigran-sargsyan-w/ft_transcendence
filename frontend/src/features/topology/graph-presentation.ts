import type { BlastRadiusResult, GraphNode, NodeKind, TopologyGraph } from "./types.ts";
import { getServiceGraph } from "./utils.ts";

// One size for both Dagre's layout and the rendered React Flow node.
export const GRAPH_NODE_WIDTH = 184;
export const GRAPH_NODE_HEIGHT = 64;
export type GraphMode = "services" | "full";
export const nodeKindLabels: Record<NodeKind, string> = {
  service: "Service", network: "Network", volume: "Volume", host: "Host", external: "External",
};

// Display-only projection. Analysis requests and service counts keep the
// original graph, even if an origin or impacted node is not visible here.
export function graphForMode<T extends TopologyGraph>(graph: T | null, mode: GraphMode): T | null {
  return graph && mode === "services" ? getServiceGraph(graph) : graph;
}

export function defaultIncidentGraphMode(graph: TopologyGraph | null, seeds: readonly string[]): GraphMode {
  if (!graph) return "services";
  const serviceIds = new Set(graph.nodes.filter((node) => node.kind === "service").map((node) => node.id));
  return seeds.some((id) => !serviceIds.has(id)) ? "full" : "services";
}

export function findVisibleNode(graph: TopologyGraph | null, id: string | undefined): GraphNode | undefined {
  return graph?.nodes.find((node) => node.id === id);
}

export function hiddenGraphNodes(full: TopologyGraph | null, visible: TopologyGraph | null, ids: readonly string[]): number {
  const visibleIds = new Set(visible?.nodes.map((node) => node.id));
  const wanted = new Set(ids);
  return full?.nodes.filter((node) => wanted.has(node.id) && !visibleIds.has(node.id)).length ?? 0;
}

// Keep both ends of a Docker name, without splitting a Unicode code point.
// IDs and full labels remain unchanged in the graph and in selected details.
export function shortNodeLabel(label: string): string {
  const chars = Array.from(label);
  return chars.length <= 24 ? label : `${chars.slice(0, 14).join("")}…${chars.slice(-9).join("")}`;
}

export function incidentNodeRole(nodeId: string, seeds: readonly string[], blastRadius?: BlastRadiusResult): string {
  if (seeds.includes(nodeId)) return "Origin";
  if (!blastRadius) return "Not assessed";
  return blastRadius.affectedNodeIds.includes(nodeId) ? "Potentially impacted" : "Unaffected";
}

// Edges are directed and have different meanings. Do not label mounts,
// connections or runs_on as service dependencies in the full graph.
export function nodeConnections(graph: TopologyGraph, nodeId: string) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const outgoing = graph.edges.flatMap((edge) => {
    const node = edge.source === nodeId ? nodes.get(edge.target) : undefined;
    return node ? [{ id: edge.id, kind: edge.kind, node }] : [];
  });
  const incoming = graph.edges.flatMap((edge) => {
    const node = edge.target === nodeId ? nodes.get(edge.source) : undefined;
    return node ? [{ id: edge.id, kind: edge.kind, node }] : [];
  });
  return { outgoing, incoming };
}
