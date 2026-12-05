import { isConsistentGraph } from "./protocol.ts";
import type { LiveTopologySnapshot, LiveTopologyState, TopologyDelta } from "./types.ts";

export function topologyRevisionOf(state: LiveTopologyState): string {
  return `${state.epoch}:${state.revision}`;
}

// A valid server snapshot is authoritative, even after an epoch change or
// a lower revision. The provider will gate events by connection lifecycle.
export function adoptTopologySnapshot(snapshot: LiveTopologySnapshot): LiveTopologyState {
  const { capturedAt, ...graph } = snapshot;
  return { ...graph, lastSnapshotCapturedAt: capturedAt };
}

export type DeltaApplication =
  | { kind: "applied"; state: LiveTopologyState }
  | { kind: "resync"; reason: "revision_mismatch" | "invalid_graph" };

function byId<T extends { id: string }>(a: T, b: T): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// Work on copies; an invalid operation must never leave a partially updated graph.
// Inputs are validated by the protocol readers before reaching this function.
export function applyTopologyDelta(state: LiveTopologyState, delta: TopologyDelta): DeltaApplication {
  if (delta.epoch !== state.epoch || delta.baseRevision !== state.revision
      || delta.revision !== state.revision + 1) {
    return { kind: "resync", reason: "revision_mismatch" };
  }

  const nodes = new Map(state.nodes.map((node) => [node.id, node]));
  const edges = new Map(state.edges.map((edge) => [edge.id, edge]));
  for (const operation of delta.operations) {
    switch (operation.op) {
      case "edge.remove":
        if (!edges.delete(operation.id)) return { kind: "resync", reason: "invalid_graph" };
        break;
      case "node.remove":
        if (!nodes.delete(operation.id)) return { kind: "resync", reason: "invalid_graph" };
        break;
      case "node.upsert":
        nodes.set(operation.node.id, operation.node);
        break;
      case "edge.upsert":
        edges.set(operation.edge.id, operation.edge);
        break;
    }
  }

  const nextNodes = [...nodes.values()].sort(byId);
  const nextEdges = [...edges.values()].sort(byId);
  if (!isConsistentGraph(nextNodes, nextEdges)) return { kind: "resync", reason: "invalid_graph" };
  return {
    kind: "applied",
    state: { ...state, revision: delta.revision, nodes: nextNodes, edges: nextEdges },
  };
}
