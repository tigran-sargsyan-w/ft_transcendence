import type { IncidentListState } from "../incidents/list-state.ts";
import type { IncidentSummary } from "../incidents/types.ts";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function activeDashboardIncidents(incidents: IncidentSummary[] | null): IncidentSummary[] {
  return incidents?.filter((incident) => incident.status === "open" || incident.status === "investigating") ?? [];
}

export function criticalDashboardIncidents(incidents: IncidentSummary[] | null): IncidentSummary[] {
  return activeDashboardIncidents(incidents).filter((incident) => incident.severity === "sev1");
}

// A REST snapshot, not a live incident feed. An unavailable snapshot is not
// an empty list and must not produce fake zero counts or fixture room links.
export function incidentDashboardView(state: IncidentListState, now = Date.now()) {
  const { incidents, phase, error } = state;
  const busy = phase === "loading" || phase === "refreshing";
  const notice = phase === "error"
    ? `${error ?? "Cannot load incidents."}${incidents !== null ? " Showing last known incidents." : " No incident snapshot available."}`
    : phase === "loading" ? "Loading incidents…"
    : phase === "refreshing" ? "Refreshing incidents… Showing last known incidents."
    : "Incident snapshot from the backend. Refresh to load the latest incidents.";
  const openCount = incidents?.filter((incident) => incident.status === "open").length ?? null;
  const resolvedCount = incidents?.filter((incident) => {
    if (incident.status !== "resolved" || !incident.resolvedAt) return false;
    const resolved = Date.parse(incident.resolvedAt);
    return resolved >= now - WEEK_MS && resolved <= now;
  }).length ?? null;
  return { incidents, busy, notice, openCount, resolvedCount };
}
