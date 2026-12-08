import type {
  GraphEdge, GraphNode, LiveTopologySnapshot, TopologyDelta,
  TopologyOperation, TopologyStatus,
} from "./types.ts";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function timestamp(value: unknown): value is string {
  return typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function revision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

const nodeKinds = new Set(["service", "network", "volume", "host", "external"]);
const nodeStatuses = new Set(["healthy", "degraded", "down", "unknown", "compromised"]);
const edgeKinds = new Set(["depends_on", "connects_to", "exposes", "runs_on", "mounts"]);

function known(value: unknown, values: ReadonlySet<string>): boolean {
  return typeof value === "string" && values.has(value);
}

function isNode(value: unknown): value is GraphNode {
  return record(value) && nonEmpty(value.id) && typeof value.label === "string"
    && known(value.kind, nodeKinds) && known(value.status, nodeStatuses)
    && (value.metadata === undefined || record(value.metadata));
}

function isEdge(value: unknown): value is GraphEdge {
  return record(value) && nonEmpty(value.id) && nonEmpty(value.source)
    && nonEmpty(value.target) && known(value.kind, edgeKinds)
    && (value.metadata === undefined || record(value.metadata));
}

export function isConsistentGraph(nodes: GraphNode[], edges: GraphEdge[]): boolean {
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edgeIds = new Set(edges.map((edge) => edge.id));
  return nodeIds.size === nodes.length && edgeIds.size === edges.length
    && edges.every((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target));
}

function payload(message: unknown, event: string): unknown {
  if (!record(message) || message.event !== event || !timestamp(message.timestamp)) return null;
  return message.payload;
}

export function readTopologySnapshot(message: unknown): LiveTopologySnapshot | null {
  const value = payload(message, "topology:snapshot");
  if (!record(value) || value.schemaVersion !== 1 || !nonEmpty(value.environmentId)
      || !timestamp(value.capturedAt) || !nonEmpty(value.epoch) || !revision(value.revision)
      || !Array.isArray(value.nodes) || !value.nodes.every(isNode)
      || !Array.isArray(value.edges) || !value.edges.every(isEdge)
      || !isConsistentGraph(value.nodes, value.edges)) return null;
  return {
    schemaVersion: 1, environmentId: value.environmentId, capturedAt: value.capturedAt,
    epoch: value.epoch, revision: value.revision, nodes: value.nodes, edges: value.edges,
  };
}

function isOperation(value: unknown): value is TopologyOperation {
  if (!record(value)) return false;
  switch (value.op) {
    case "edge.remove":
    case "node.remove": return nonEmpty(value.id);
    case "node.upsert": return isNode(value.node);
    case "edge.upsert": return isEdge(value.edge);
    default: return false;
  }
}

export function readTopologyDelta(message: unknown): TopologyDelta | null {
  const value = payload(message, "topology:delta");
  if (!record(value) || !nonEmpty(value.epoch) || !revision(value.baseRevision)
      || !revision(value.revision) || value.revision !== value.baseRevision + 1
      || !Array.isArray(value.operations) || !value.operations.length
      || !value.operations.every(isOperation)) return null;
  return {
    epoch: value.epoch, baseRevision: value.baseRevision,
    revision: value.revision, operations: value.operations,
  };
}

export function readTopologyStatus(message: unknown): TopologyStatus | null {
  const value = payload(message, "topology:status");
  if (!record(value)) return null;
  if (value.stale === false && value.since === null) return { stale: false, since: null };
  if (value.stale === true && timestamp(value.since)) return { stale: true, since: value.since };
  return null;
}
