import type { IncidentSummary, IncidentSeverity } from "./type";
import type { TopologySnapshot } from "../topology/types";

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
