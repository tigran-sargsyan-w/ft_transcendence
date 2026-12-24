import type { AnalyzeRequest } from '../../src/modules/analysis/graph-engine-client.js';
import { validateResults } from '../../src/modules/analysis/result-validation.js';

const request: AnalyzeRequest = {
  topology: {
    schemaVersion: 1,
    environmentId: 'demo',
    topologyRevision: 'epoch:1',
    capturedAt: '2026-11-02T10:00:00Z',
    nodes: ['api', 'db'].map((id) => ({
      id, kind: 'service', label: id, status: 'healthy',
    })),
    edges: [{ id: 'api-db', source: 'api', target: 'db', kind: 'depends_on' }],
  },
  analyses: ['blast_radius', 'attack_paths', 'critical_nodes'],
  options: { seedNodeIds: ['api'] },
};

const path = { nodeIds: ['api', 'db'], edgeIds: ['api-db'], score: 0.5 };
const results = {
  blastRadius: {
    seedNodeIds: ['api'],
    affectedNodeIds: ['api'],
    affectedEdgeIds: [],
    depthByNodeId: { api: 0 },
  },
  attackPaths: { seedNodeIds: ['api'], paths: [path] },
  criticalNodes: {
    nodes: [{ nodeId: 'db', score: 1, reasons: ['many_dependents'] }],
  },
};

describe('Graph Engine result contract', () => {
  it('accepts all three analyses for the sent topology', () => {
    expect(() => validateResults(results, request)).not.toThrow();
  });

  it.each([
    { seedNodeIds: ['db'] },
    { affectedNodeIds: ['unknown'] },
    { affectedEdgeIds: ['unknown'] },
    { depthByNodeId: {} },
    { depthByNodeId: { api: 1 } },
    { affectedNodeIds: ['api', 'db'], depthByNodeId: { api: 0, db: -1 } },
  ])('rejects invalid blast radius fields %j', (change) => {
    const blastRadius = { ...results.blastRadius, ...change };

    expect(() => validateResults({ ...results, blastRadius }, request))
      .toThrow('blast_radius');
  });

  it.each([
    { nodeIds: ['db', 'api'] },
    { nodeIds: ['api', 'unknown'] },
    { edgeIds: ['unknown'] },
    { edgeIds: [] },
    { score: -1 },
  ])('rejects invalid path fields %j', (change) => {
    const attackPaths = { ...results.attackPaths, paths: [{ ...path, ...change }] };

    expect(() => validateResults({ ...results, attackPaths }, request))
      .toThrow('attack_paths');
  });
});
