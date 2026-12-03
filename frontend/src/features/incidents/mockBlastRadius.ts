import { mockTopology } from "../topology/mockTopology";
import type { BlastRadiusAnalysis, EdgeKind } from "../topology/types";

const TRAVERSED_KINDS: EdgeKind[] = ["depends_on", "mounts", "runs_on"];

export function mockBlastRadiusFor(seedNodeIds: string[]): BlastRadiusAnalysis {
  const seeds = [...seedNodeIds].sort();
  const depthByNodeId: Record<string, number> = {};
  const affectedEdgeIds: string[] = [];
  seeds.forEach((id) => (depthByNodeId[id] = 0));

  let frontier = seeds;
  for (let depth = 1; frontier.length > 0; depth++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const edge of mockTopology.edges) {
        if (edge.target !== id || !TRAVERSED_KINDS.includes(edge.kind)) continue;
        if (edge.source in depthByNodeId) continue;
        depthByNodeId[edge.source] = depth;
        affectedEdgeIds.push(edge.id);
        next.push(edge.source);
      }
    }
    frontier = next;
  }

  const affectedNodeIds = Object.keys(depthByNodeId).sort(
    (a, b) => depthByNodeId[a] - depthByNodeId[b] || a.localeCompare(b),
  );

  return {
    environmentId: mockTopology.environmentId,
    topologyRevision: "mock:1",
    analyzedAt: "2026-11-09T09:30:01Z",
    freshness: "current",
    results: {
      blastRadius: {
        seedNodeIds: seeds,
        affectedNodeIds,
        affectedEdgeIds,
        depthByNodeId,
      },
    },
  };
}
