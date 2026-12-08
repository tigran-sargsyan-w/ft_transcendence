import { api, ApiError } from "../../services/api.ts";
import type { AnalysisFreshness, BlastRadiusResult } from "./types.ts";

export type AnalysisKind = "critical_nodes" | "blast_radius" | "attack_paths";
export type CriticalNodeResult = { nodeId: string; score: number; reasons: string[] };
export type AttackPath = { nodeIds: string[]; edgeIds: string[]; score: number };
export type AttackPathsResult = { seedNodeIds: string[]; paths: AttackPath[] };

export type AnalysisResponse = {
  environmentId: string;
  topologyRevision: string;
  analyzedAt: string;
  freshness: AnalysisFreshness;
  results: {
    criticalNodes?: { nodes: CriticalNodeResult[] };
    blastRadius?: BlastRadiusResult;
    attackPaths?: AttackPathsResult;
  };
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(nonEmpty);
}
function unique(value: string[]): boolean {
  return new Set(value).size === value.length;
}
function score(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}
function freshness(value: unknown): value is AnalysisFreshness {
  return value === "current" || value === "stale" || value === "unverifiable";
}
function sameSeeds(value: unknown, seeds: readonly string[]): value is string[] {
  return strings(value) && unique(value) && value.length === seeds.length && value.every((id) => seeds.includes(id));
}
function criticalNode(value: unknown): value is CriticalNodeResult {
  return record(value) && nonEmpty(value.nodeId) && score(value.score) && strings(value.reasons);
}
function attackPath(value: unknown): value is AttackPath {
  return record(value) && strings(value.nodeIds) && value.nodeIds.length >= 2 && unique(value.nodeIds)
    && strings(value.edgeIds) && value.edgeIds.length === value.nodeIds.length - 1 && score(value.score);
}
function blastRadius(value: unknown, seeds: readonly string[]): value is BlastRadiusResult {
  if (!record(value) || !sameSeeds(value.seedNodeIds, seeds) || !strings(value.affectedNodeIds)
      || !unique(value.affectedNodeIds) || !strings(value.affectedEdgeIds) || !unique(value.affectedEdgeIds)
      || !record(value.depthByNodeId)) return false;
  const depths = value.depthByNodeId;
  const affected = value.affectedNodeIds;
  return Object.keys(depths).length === value.affectedNodeIds.length
    && value.affectedNodeIds.every((id) => Object.hasOwn(depths, id)
      && typeof depths[id] === "number" && Number.isSafeInteger(depths[id]) && depths[id] >= 0
      && (seeds.includes(id) ? depths[id] === 0 : depths[id] > 0))
    && seeds.every((id) => Object.hasOwn(depths, id) && depths[id] === 0 && affected.includes(id));
}

// api() already unwraps the Nest data envelope. Reject a missing or malformed
// requested result instead of interpreting it as an empty successful analysis.
export function readAnalysisResponse(kind: AnalysisKind, value: unknown, seeds: readonly string[]): AnalysisResponse | null {
  if (!record(value) || !nonEmpty(value.environmentId) || !nonEmpty(value.topologyRevision)
      || !nonEmpty(value.analyzedAt) || !Number.isFinite(Date.parse(value.analyzedAt))
      || !freshness(value.freshness) || !record(value.results)) return null;
  const results: AnalysisResponse["results"] = {};
  if (kind === "critical_nodes") {
    const result = value.results.criticalNodes;
    if (!record(result) || !Array.isArray(result.nodes) || !result.nodes.every(criticalNode)
        || !unique(result.nodes.map((node) => node.nodeId))) return null;
    results.criticalNodes = { nodes: result.nodes };
  } else if (kind === "blast_radius") {
    const result = value.results.blastRadius;
    if (!blastRadius(result, seeds)) return null;
    results.blastRadius = result;
  } else {
    const result = value.results.attackPaths;
    if (!record(result) || !sameSeeds(result.seedNodeIds, seeds) || !Array.isArray(result.paths)
        || result.paths.length > 20 || !result.paths.every(attackPath)
        || !result.paths.every((path) => path.edgeIds.length <= 5 && seeds.includes(path.nodeIds[0]))) return null;
    results.attackPaths = { seedNodeIds: result.seedNodeIds, paths: result.paths };
  }
  return {
    environmentId: value.environmentId, topologyRevision: value.topologyRevision,
    analyzedAt: value.analyzedAt, freshness: value.freshness, results,
  };
}

export async function requestAnalysis(environmentId: string, kind: AnalysisKind, seeds: readonly string[], signal: AbortSignal) {
  const timeout = AbortSignal.timeout(12_000);
  let value: unknown;
  try {
    value = await api<unknown>(`/environments/${encodeURIComponent(environmentId)}/analyses`, {
      method: "POST",
      body: JSON.stringify({ analyses: [kind], ...(kind === "critical_nodes" ? {} : { seedNodeIds: seeds }) }),
      signal: AbortSignal.any([signal, timeout]),
    });
  } catch (error) {
    if (!signal.aborted && timeout.aborted) throw new ApiError("ANALYSIS_TIMEOUT", "Analysis request timed out", 0);
    throw error;
  }
  const result = readAnalysisResponse(kind, value, seeds);
  if (!result || result.environmentId !== environmentId) {
    throw new ApiError("INVALID_ANALYSIS_RESPONSE", "Invalid analysis response", 200);
  }
  return result;
}
