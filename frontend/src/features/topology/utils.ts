import type {
  GraphNode,
  NodeStatus,
  TopologyGraph,
  CriticalNodeRow,
} from "./types.ts";

// Worst first: the services that need attention come at the top.
export const STATUS_ORDER: NodeStatus[] = [
  "compromised",
  "down",
  "degraded",
  "unknown",
  "healthy",
];

const statusRank = (status: NodeStatus) => STATUS_ORDER.indexOf(status);

/** Service nodes only, worst status first, then by name. */
export function getServices(nodes: GraphNode[]): GraphNode[] {
  return nodes
    .filter((node) => node.kind === "service")
    .sort(
      (a, b) =>
        statusRank(a.status) - statusRank(b.status) ||
        a.label.localeCompare(b.label),
    );
}

/** How many nodes have each status (every status present, 0 when none). */
export function countByStatus(nodes: GraphNode[]): Record<NodeStatus, number> {
  const counts = Object.fromEntries(
    STATUS_ORDER.map((status) => [status, 0]),
  ) as Record<NodeStatus, number>;
  for (const node of nodes) counts[node.status]++;
  return counts;
}

export function getDownServices(topology: TopologyGraph): GraphNode[] {
  const downServices = topology.nodes.filter(
    (service) => service.kind === "service" && service.status === "down",
  );

  return downServices;
}

export function getCriticality(
  criticalNodes: CriticalNodeRow[],
  nodeId: string,
): number | undefined {
  return criticalNodes.find((n) => n.id === nodeId)?.score;
}

function metadataString(node: GraphNode, key: string): string | undefined {
  const value = node.metadata?.[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function getServiceDetails(node: GraphNode) {
  return {
    node,
    id: node.id,
    name: node.label,
    status: node.status,
    image: metadataString(node, "image"),
    composeProject: metadataString(node, "composeProject"),
  };
}

export function getDependencies(
  topology: TopologyGraph,
  nodeId: string,
): string[] {
  const dependencyIds = topology.edges
    .filter((e) => e.source === nodeId)
    .map((s) => s.target);

  return topology.nodes
    .filter((n) => dependencyIds.includes(n.id))
    .map((n) => n.label);
}

export function getIsUsedBy(
  topology: TopologyGraph,
  nodeId: string,
): string[] {
  const dependentIds = topology.edges
    .filter((e) => e.target === nodeId)
    .map((e) => e.source);

  return topology.nodes
    .filter((n) => dependentIds.includes(n.id))
    .map((n) => n.label);
}

export function getServiceGraph<T extends TopologyGraph>(topology: T): T {
  const nodes = topology.nodes.filter((n) => n.kind === "service");
  const ids = new Set(nodes.map((n) => n.id));
  const edges = topology.edges.filter(
    (e) => e.kind === "depends_on" && ids.has(e.source) && ids.has(e.target),
  );
  return { ...topology, nodes, edges };
}
