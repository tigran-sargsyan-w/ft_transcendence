import { analysisFreshness, currentCriticalNodes, type AnalysisSlot } from "../topology/analysis-state.ts";
import { isTopologyCurrent, type TopologySubscriptionState } from "../topology/subscription.ts";

export function dashboardCriticalView(slot: AnalysisSlot, topology: TopologySubscriptionState, rateLimited: boolean) {
  const freshness = analysisFreshness(slot, topology);
  const rows = !slot.pending && !slot.error ? currentCriticalNodes(slot, topology) : undefined;
  const top3 = rows && [...rows].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, 3);
  const notice = !isTopologyCurrent(topology) ? "Analysis requires current topology."
    : slot.pending ? "Running critical nodes analysis…"
    : slot.error ? `Analysis failed (${slot.error}).`
    : freshness === "stale" ? "Stale — waiting for a current analysis."
    : freshness === "unverifiable" ? "Unverifiable — findings are hidden."
    : top3 ? "Current critical nodes analysis." : "No analysis result yet.";
  return {
    top3, notice, freshness,
    revision: slot.result?.topologyRevision ?? null,
    analyzedAt: slot.result?.analyzedAt ?? null,
    canRun: isTopologyCurrent(topology) && !slot.pending && !rateLimited,
  };
}
