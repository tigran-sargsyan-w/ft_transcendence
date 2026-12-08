import type { IncidentListState } from "../incidents/list-state.ts";
import { activeDashboardIncidents } from "../incidents/dashboard-state.ts";
import { incidentImpactView } from "../incidents/impact-state.ts";
import type { AnalysisSlot } from "../topology/analysis-state.ts";
import type { TopologySubscriptionState } from "../topology/subscription.ts";

export type DashboardImpactRequest = { incidentId: string; previousSlot: AnalysisSlot };

export function dashboardImpactView(
  list: IncidentListState, selectedId: string, requested: DashboardImpactRequest | null,
  topology: TopologySubscriptionState, slot: AnalysisSlot, rateLimited: boolean,
) {
  const options = activeDashboardIncidents(list.incidents);
  const selected = options.find((incident) => incident.id === selectedId);
  const ready = list.phase === "ready" && list.incidents !== null;
  const impact = selected ? incidentImpactView(selected, topology, slot) : null;
  // Even identical recorded origins do not authorize relabelling a result as
  // another incident's analysis. Selection alone never runs a request.
  const matchingRequest = !!selected && requested?.incidentId === selected.id
    && slot !== requested.previousSlot && (!slot.result || slot.result !== requested.previousSlot.result);
  const currentImpact = ready && matchingRequest ? impact?.impacted ?? null : null;
  const notice = !ready ? "Waiting for a refreshed incident snapshot."
    : options.length === 0 ? "No active incidents."
    : !selected ? "Select an active incident to assess potential impact."
    : impact?.blockedReason ? impact.blockedReason
    : slot.pending ? matchingRequest ? "Running blast radius…" : "A previous blast radius request is still running."
    : !matchingRequest ? "Run blast radius for this incident."
    : slot.error ? `Analysis failed (${slot.error}).`
    : currentImpact !== null ? "Current blast radius for the selected incident."
    : slot.result ? "Findings are stale or unverifiable. Run the analysis again."
    : "No analysis result yet. Run blast radius.";
  return {
    options, selected, ready, notice,
    seedLabels: impact?.seedLabels ?? [],
    impacted: currentImpact,
    resultFreshness: ready && matchingRequest ? impact?.resultFreshness ?? null : null,
    result: ready && matchingRequest ? slot.result : null,
    canRun: ready && !!selected && !!impact && !impact.blockedReason && !slot.pending && !rateLimited,
  };
}
