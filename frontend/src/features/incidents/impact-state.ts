import { analysisFreshness, currentImpactedServices, type AnalysisSlot } from "../topology/analysis-state.ts";
import { isTopologyCurrent, type TopologySubscriptionState } from "../topology/subscription.ts";
import type { IncidentSummary } from "./types.ts";

function sameSeeds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && new Set(left).size === left.length
    && new Set(right).size === right.length && left.every((id) => right.includes(id));
}

// Reuse the shared controller's revision, generation and collector checks.
// Keep origin IDs intact: an incident can outlive a removed node or a changed
// environment. Never interpret unavailable findings as zero impact.
export function incidentImpactView(
  incident: Pick<IncidentSummary, "environmentId" | "seedNodeIds">,
  topology: TopologySubscriptionState,
  slot: AnalysisSlot,
) {
  const currentGraph = isTopologyCurrent(topology) ? topology.graph : null;
  const freshness = analysisFreshness(slot, topology);
  const graph = currentGraph?.environmentId === incident.environmentId ? currentGraph : null;
  const seeds = incident.seedNodeIds;
  const nodes = new Map(graph?.nodes.map((node) => [node.id, node]));
  const missing = graph ? seeds.filter((id) => !nodes.has(id)) : [];
  const validSeeds = seeds.length > 0 && seeds.length <= 50 && new Set(seeds).size === seeds.length;
  const blockedReason = !currentGraph ? "Waiting for current topology."
    : !graph ? "The incident belongs to a different environment."
    : !validSeeds ? "The incident has invalid origin nodes."
    : missing.length ? `Origin nodes no longer present: ${missing.join(", ")}.` : null;
  const result = slot.result;
  const blast = result?.results.blastRadius;
  const matches = !!result && !!blast && result.environmentId === incident.environmentId
    && sameSeeds(slot.seeds, seeds) && sameSeeds(blast.seedNodeIds, seeds);
  const blastRadius = !blockedReason && !slot.pending && !slot.error && matches && freshness === "current"
    ? blast : undefined;
  const services = graph?.nodes.filter((node) => node.kind === "service");
  return {
    graph,
    blockedReason,
    seedLabels: seeds.map((id) => nodes.get(id)?.label ?? id),
    blastRadius,
    resultFreshness: result ? !matches ? "unverifiable" as const
      : freshness === "current" && blockedReason ? "stale" as const : freshness : null,
    down: services?.filter((node) => node.status === "down").length ?? null,
    healthy: services?.filter((node) => node.status === "healthy").length ?? null,
    impacted: blastRadius ? currentImpactedServices(slot, topology) : null,
  };
}
