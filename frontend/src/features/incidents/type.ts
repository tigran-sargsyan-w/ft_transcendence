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
  commander: UserRef | null;
  seedNodeIds: string[]; // services at the origin of the incident
}

export type IncidentRole = "commander" | "responder" | "observer";

export interface IncidentParticipant {
  user: UserRef;
  role: IncidentRole;
}

export interface IncidentStatusChange {
  status: IncidentStatus;
  at: string;
}

export interface Incident extends IncidentSummary {
  version: number;
  participants: IncidentParticipant[];
  statusHistory: IncidentStatusChange[];
  myRole: IncidentRole | null;
}
