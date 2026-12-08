import { api, ApiError } from "../../services/api.ts";
import { readIncident, readIncidentList, readTimeline, readTimelineEntry } from "./protocol.ts";
import type {
  IncidentSeverity,
  IncidentStatus,
  TimelineKind,
} from "./type.ts";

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

// Keep protocol failures distinct from empty lists and backend HTTP errors.
function requireResponse<T>(value: T | null): T {
  if (value === null) throw new ApiError("INVALID_INCIDENT_RESPONSE", "Invalid incident response", 200);
  return value;
}

export async function listIncidents(filters: IncidentFilters = {}, signal?: AbortSignal) {
  const value = await api<unknown>("/incidents" + toQuery({ ...filters }), { signal });
  return requireResponse(readIncidentList(value));
}

export async function getIncident(id: string, signal?: AbortSignal) {
  const value = await api<unknown>(incidentPath(id), { signal });
  return requireResponse(readIncident(value, id));
}

export async function createIncident(incident: NewIncident, signal?: AbortSignal) {
  const value = await api<unknown>("/incidents", {
    method: "POST", body: JSON.stringify(incident), signal,
  });
  return requireResponse(readIncident(value));
}

export async function updateIncident(id: string, changes: IncidentChanges, signal?: AbortSignal) {
  const value = await api<unknown>(incidentPath(id), {
    method: "PATCH", body: JSON.stringify(changes), signal,
  });
  return requireResponse(readIncident(value, id));
}

export async function getTimeline(id: string, filters: TimelineFilters = {}, signal?: AbortSignal) {
  const query = toQuery({
    kind: filters.kind?.length ? filters.kind.join(",") : undefined,
    order: filters.order,
    nodeId: filters.nodeId,
  });
  const value = await api<unknown>(incidentPath(id) + "/timeline" + query, { signal });
  return requireResponse(readTimeline(value, id));
}

export async function addNote(id: string, body: string, signal?: AbortSignal) {
  const value = await api<unknown>(incidentPath(id) + "/notes", {
    method: "POST", body: JSON.stringify({ body }), signal,
  });
  return requireResponse(readTimelineEntry(value, id));
}
