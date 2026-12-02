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

export interface CriticalNodeRow {
  id: string;
  label: string;
  status: GraphNode["status"];
  score: number;
  reasons: string[];
}

// POST /environments/:environmentId/analyses (docs/architecture/analysis-api.md)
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
