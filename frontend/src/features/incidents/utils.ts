import type {
  IncidentSummary,
  IncidentSeverity,
  TimelineEntry,
  TimelineKind,
  Incident,
  IncidentStatus,
} from "./type";
import type { TopologySnapshot } from "../topology/types";
import { mockTimeline } from "./mockTimeline";
import { extractTime } from "@/lib/date";

export function getRunningIncidents(
  nodesId: string,
  incidents: IncidentSummary[],
): IncidentSummary[] {
  const runningIncidentsOfNode = incidents.filter(
    (i) => i.seedNodeIds.includes(nodesId) && i.status !== "resolved",
  );

  return runningIncidentsOfNode;
}

export const severityBannerClasses: Record<IncidentSeverity, string> = {
  sev1: "bg-severity-sev1/15 text-severity-sev1 ring-severity-sev1/30",
  sev2: "bg-severity-sev2/15 text-severity-sev2 ring-severity-sev2/30",
  sev3: "bg-severity-sev3/15 text-severity-sev3 ring-severity-sev3/30",
  sev4: "bg-severity-sev4/15 text-severity-sev4 ring-severity-sev4/30",
};

export function getServicesLabel(
  topology: TopologySnapshot,
  servicesId: string[],
): string[] {
  const servicesLabel = topology.nodes
    .filter((service) => servicesId.includes(service.id))
    .map((service) => service.label);
  return servicesLabel;
}

export function getTimelineEvents(incidentId: string): TimelineEntry[] {
  const timeLineEvents = mockTimeline.filter(
    (entry) => entry.incidentId === incidentId,
  );

  return timeLineEvents;
}

export const timelineKindLabels: Record<TimelineKind, string> = {
  status_change: "Status",
  severity_change: "Severity",
  action: "Action",
  note: "Note",
  infra_event: "Infra",
  analysis: "Analysis",
};

export const timelineKindDotClasses: Record<TimelineKind, string> = {
  status_change: "bg-amber-500 ring-amber-500",
  severity_change: "bg-amber-500 ring-amber-500",
  action: "bg-emerald-500 ring-emerald-500",
  note: "bg-zinc-400 ring-zinc-400",
  infra_event: "bg-red-500 ring-red-500",
  analysis: "bg-blue-500 ring-blue-500",
};

export function getStepTime(
  incident: Incident,
  stepStatus: IncidentStatus,
): string | null {
  const step = incident.statusHistory.find(
    (item) => item.status === stepStatus,
  );
  if (!step) return null;
  const formattedStepTime = extractTime(step.at);
  return formattedStepTime;
}
