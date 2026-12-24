import type { AnalyzeRequest } from '../../src/modules/analysis/graph-engine-client.js';

// The engine finds only the starting nodes and no outgoing paths.
export function resultsFor({ analyses, options }: AnalyzeRequest) {
  const seedNodeIds = options?.seedNodeIds ?? [];
  const results: Record<string, unknown> = {};

  if (analyses.includes('blast_radius')) {
    results.blastRadius = {
      seedNodeIds,
      affectedNodeIds: seedNodeIds,
      affectedEdgeIds: [],
      depthByNodeId: Object.fromEntries(seedNodeIds.map((id) => [id, 0])),
    };
  }
  if (analyses.includes('attack_paths')) {
    results.attackPaths = { seedNodeIds, paths: [] };
  }
  if (analyses.includes('critical_nodes')) {
    results.criticalNodes = { nodes: [] };
  }

  return results;
}
