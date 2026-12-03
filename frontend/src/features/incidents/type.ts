import type { UserRef } from "@/types/user";

export type IncidentSeverity = "sev1" | "sev2" | "sev3" | "sev4";

export type IncidentStatus = "open" | "investigating" | "resolved";

export interface IncidentSummary {
  id: string;
  title: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  environmentId: string;
  startedAt: string;
  resolvedAt: string | null;
  commander: UserRef; // always set: the creator by default
  seedNodeIds: string[]; // services at the origin of the incident
}

export interface IncidentStatusChange {
  status: IncidentStatus;
  at: string;
}

export interface Incident extends IncidentSummary {
  version: number;
  participants: UserRef[];
  statusHistory: IncidentStatusChange[];
  myRole: null; // v1: no incident roles
}

export type TimelineKind =
  | "status_change"
  | "severity_change"
  | "action"
  | "note"
  | "infra_event"
  | "analysis";

export interface TimelineEntry {
  id: string;
  seq: number;
  incidentId: string;
  kind: TimelineKind;
  occurredAt: string;
  summary: string;
  author: UserRef | null;
  nodeIds: string[];
  data: Record<string, unknown>;
}
