import type {
  TimelineKind,
  Incident,
  IncidentStatus,
} from "./types";
import { extractTime } from "@/lib/date";

export const timelineKindLabels: Record<TimelineKind, string> = {
  status_change: "Status",
  severity_change: "Severity",
  action: "Action",
  note: "Note",
  infra_event: "Infra",
  analysis: "Analysis",
};

export function getStepTime(
  incident: Incident,
  stepStatus: IncidentStatus,
): string | null {
  if (stepStatus === "open") return extractTime(incident.startedAt);
  if (stepStatus === "resolved") return incident.resolvedAt ? extractTime(incident.resolvedAt) : null;
  const step = [...incident.statusHistory].reverse().find(
    (item) => item.status === stepStatus,
  );
  if (!step) return null;
  const formattedStepTime = extractTime(step.at);
  return formattedStepTime;
}
