import {
  isId,
  isIdList,
  isRecord,
} from '../../shared/validation/response-guards.js';
import { RESULT_KEYS } from './analyses.js';
import type { AnalyzeRequest } from './graph-engine-client.js';

const isScore = (value: unknown) =>
  typeof value === 'number' && value >= 0 && value <= 1;

const knownIds = (ids: unknown, known: Set<string>): ids is string[] =>
  isIdList(ids) && ids.every((id) => known.has(id));

function validBlastRadius(
  result: Record<string, unknown>,
  nodes: Set<string>,
  edges: Set<string>,
  seeds: Set<string>,
) {
  const { affectedNodeIds, affectedEdgeIds, depthByNodeId } = result;

  if (
    !knownIds(affectedNodeIds, nodes) ||
    !knownIds(affectedEdgeIds, edges) ||
    !isRecord(depthByNodeId)
  ) {
    return false;
  }

  const affected = new Set(affectedNodeIds);

  return (
    affected.size === Object.keys(depthByNodeId).length &&
    [...seeds].every((id) => affected.has(id) && depthByNodeId[id] === 0) &&
    affectedNodeIds.every((id) => {
      const depth = depthByNodeId[id];

      return typeof depth === 'number' && Number.isSafeInteger(depth) && depth >= 0;
    })
  );
}

// Validate the answers against the exact topology sent, even if a newer
// revision has arrived while the engine was working.
export function validateResults(
  results: Record<string, unknown>,
  request: AnalyzeRequest,
) {
  const nodes = new Set(request.topology.nodes.map((node) => node.id));
  const edges = new Set(request.topology.edges.map((edge) => edge.id));
  const seeds = new Set(request.options?.seedNodeIds);
  const keys: Record<string, string> = RESULT_KEYS;

  for (const id of request.analyses) {
    const result = results[keys[id]];

    if (!isRecord(result)) {
      throw new Error(`The Graph Engine sent no result for ${id}`);
    }

    if (id === 'critical_nodes') {
      if (
        Array.isArray(result.nodes) &&
        result.nodes.every(
          (node: unknown) =>
            isRecord(node) &&
            isId(node.nodeId) &&
            nodes.has(node.nodeId) &&
            isScore(node.score) &&
            isIdList(node.reasons),
        )
      ) {
        continue;
      }
    } else if (
      knownIds(result.seedNodeIds, seeds) &&
      new Set(result.seedNodeIds).size === seeds.size
    ) {
      if (id === 'blast_radius' && validBlastRadius(result, nodes, edges, seeds)) {
        continue;
      }

      if (
        id === 'attack_paths' &&
        Array.isArray(result.paths) &&
        result.paths.every(
          (path: unknown) =>
            isRecord(path) &&
            knownIds(path.nodeIds, nodes) &&
            knownIds(path.edgeIds, edges) &&
            path.edgeIds.length > 0 &&
            path.nodeIds.length === path.edgeIds.length + 1 &&
            seeds.has(path.nodeIds[0]) &&
            isScore(path.score),
        )
      ) {
        continue;
      }
    }

    throw new Error(`The Graph Engine sent a malformed result for ${id}`);
  }
}
