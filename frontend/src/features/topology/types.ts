export type NodeKind = "service" | "network" | "volume" | "host" | "external";

export type NodeStatus =
  | "healthy"
  | "degraded"
  | "down"
  | "unknown"
  | "compromised";

export type EdgeKind =
  | "depends_on"
  | "connects_to"
  | "exposes"
  | "runs_on"
  | "mounts";

export type GraphNode = {
  id: string;
  kind: NodeKind;
  label: string;
  status: NodeStatus;
  metadata?: Record<string, unknown>;
};

export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  metadata?: Record<string, unknown>;
};

export type TopologySnapshot = {
  schemaVersion: 1;
  environmentId: string;
  capturedAt: string;
  topologyRevision?: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
};

// Rendering and selectors need graph data, not a fabricated capturedAt.
export type TopologyGraph = Pick<TopologySnapshot, "nodes" | "edges">;

export interface CriticalNodeRow {
  id: string;
  label: string;
  status: GraphNode["status"];
  score: number;
  reasons: string[];
}

export type AnalysisFreshness = "current" | "stale" | "unverifiable";

export interface BlastRadiusResult {
  seedNodeIds: string[];
  affectedNodeIds: string[];
  affectedEdgeIds: string[];
  depthByNodeId: Record<string, number>;
}

export interface BlastRadiusAnalysis {
  environmentId: string;
  topologyRevision: string; // `<epoch>:<revision>`
  analyzedAt: string; // ISO 8601 UTC
  freshness: AnalysisFreshness;
  results: {
    blastRadius: BlastRadiusResult;
  };
}

// The Socket.IO snapshot is a separate contract from the Graph Engine snapshot.
export type LiveTopologySnapshot = Omit<TopologySnapshot, "topologyRevision"> & {
  epoch: string;
  revision: number;
};

export type TopologyOperation =
  | { op: "edge.remove"; id: string }
  | { op: "node.remove"; id: string }
  | { op: "node.upsert"; node: GraphNode }
  | { op: "edge.upsert"; edge: GraphEdge };

export type TopologyDelta = {
  epoch: string;
  baseRevision: number;
  revision: number;
  operations: TopologyOperation[];
};

export type TopologyStatus = {
  stale: boolean;
  since: string | null;
};

// Deltas do not carry capturedAt. Keep the last snapshot's timestamp explicitly
// named rather than presenting it as the time of the latest graph change.
export type LiveTopologyState = Omit<LiveTopologySnapshot, "capturedAt"> & {
  lastSnapshotCapturedAt: string;
};
