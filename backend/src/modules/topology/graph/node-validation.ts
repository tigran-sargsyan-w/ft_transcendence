import { validationError } from '../../../shared/validation/validation-error.js';
import type { TopologySnapshot } from './graph.types.js';

// Both analyses and incidents accept seed nodes from the current topology.
export function checkNodeIds(snapshot: TopologySnapshot, ids: string[]) {
  const nodes = new Set(snapshot.nodes.map((node) => node.id));
  const unknown = ids.filter((id) => !nodes.has(id));

  if (unknown.length > 0) {
    throw validationError({
      seedNodeIds: unknown.map((id) => `${id} is not a node of the topology`),
    });
  }
}
