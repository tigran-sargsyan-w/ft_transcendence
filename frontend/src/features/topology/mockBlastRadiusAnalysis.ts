/**
 * What POST /api/v1/environments/:environmentId/analyses returns under `data`
 * for { analyses: ["blast_radius"], seedNodeIds: <the down services> } on
 * mockTopology (docs/architecture/analysis-api.md,
 * services/graph-engine/app/blast_radius.py).
 *
 * Seeds: collector and postgres, the two `down` services (Nest sorts them).
 * The engine walks the depends_on, mounts and runs_on edges backwards, from
 * each seed to the nodes that depend on it:
 * - collector: nothing depends on it
 * - postgres (0) ← backend (1) ← nginx, frontend (2)
 * The host, the network, the volume and the internet are never reached: the
 * seeds are services, and no service depends on them in that direction.
 *
 * affectedNodeIds contains the seeds themselves (depth 0), sorted by depth
 * then id, like the engine. Impacted services = affected services minus the
 * seeds: backend, frontend, nginx.
 */

import type { BlastRadiusAnalysis } from "./types";

export const mockBlastRadiusAnalysis: BlastRadiusAnalysis = {
  environmentId: "env_local_compose",
  topologyRevision: "mock:1",
  analyzedAt: "2026-11-09T09:30:01Z", // just after mockTopology.capturedAt
  freshness: "current",
  results: {
    blastRadius: {
      seedNodeIds: ["svc:transcendence:collector", "svc:transcendence:postgres"],
      affectedNodeIds: [
        "svc:transcendence:collector",
        "svc:transcendence:postgres",
        "svc:transcendence:backend",
        "svc:transcendence:frontend",
        "svc:transcendence:nginx",
      ],
      // In the order the engine walks them
      affectedEdgeIds: [
        "depends_on:svc:transcendence:backend>svc:transcendence:postgres",
        "depends_on:svc:transcendence:nginx>svc:transcendence:backend",
        "depends_on:svc:transcendence:frontend>svc:transcendence:backend",
      ],
      depthByNodeId: {
        "svc:transcendence:collector": 0,
        "svc:transcendence:postgres": 0,
        "svc:transcendence:backend": 1,
        "svc:transcendence:nginx": 2,
        "svc:transcendence:frontend": 2,
      },
    },
  },
};
