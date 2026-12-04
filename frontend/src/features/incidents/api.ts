import { api } from "@/services/api";
import type {
  Incident,
  IncidentSeverity,
  IncidentStatus,
  IncidentSummary,
  TimelineEntry,
  TimelineKind,
} from "./type";

export interface IncidentFilters {
  status?: IncidentStatus;
  severity?: IncidentSeverity;
  environmentId?: string;
}

export interface TimelineFilters {
  kind?: TimelineKind[];
  order?: "asc" | "desc";
  nodeId?: string;
}

export interface NewIncident {
  title: string;
  severity: IncidentSeverity;
  environmentId: string;
  seedNodeIds: string[];
}

export interface IncidentChanges {
  version: number;
  status?: IncidentStatus;
  severity?: IncidentSeverity;
  title?: string;
  commanderId?: string;
}

function toQuery(params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) query.set(key, value);
  }
  const text = query.toString();
  return text ? "?" + text : "";
}

const incidentPath = (id: string) => "/incidents/" + encodeURIComponent(id);

export function listIncidents(filters: IncidentFilters = {}, signal?: AbortSignal) {
  return api<IncidentSummary[]>("/incidents" + toQuery({ ...filters }), { signal });
}

export function getIncident(id: string, signal?: AbortSignal) {
  return api<Incident>(incidentPath(id), { signal });
}

export function createIncident(incident: NewIncident, signal?: AbortSignal) {
  return api<Incident>("/incidents", {
    method: "POST", body: JSON.stringify(incident), signal,
  });
}

export function updateIncident(id: string, changes: IncidentChanges, signal?: AbortSignal) {
  return api<Incident>(incidentPath(id), {
    method: "PATCH", body: JSON.stringify(changes), signal,
  });
}

export function getTimeline(id: string, filters: TimelineFilters = {}, signal?: AbortSignal) {
  const query = toQuery({
    kind: filters.kind?.length ? filters.kind.join(",") : undefined,
    order: filters.order,
    nodeId: filters.nodeId,
  });
  return api<TimelineEntry[]>(incidentPath(id) + "/timeline" + query, { signal });
}

export function addNote(id: string, body: string, signal?: AbortSignal) {
  return api<TimelineEntry>(incidentPath(id) + "/notes", {
    method: "POST", body: JSON.stringify({ body }), signal,
  });
}
