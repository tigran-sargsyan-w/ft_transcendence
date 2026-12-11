import type { UserRef } from "../../types/user.ts";
import type { Incident, IncidentSummary, IncidentStatusChange, TimelineEntry } from "./types.ts";

// Keep the implemented API shape distinct from the temporary UI fixtures.
export interface IncidentV1 extends Incident {
  participants: [];
  runbook: [];
  latestAnalysis: null;
}

const statuses = new Set(["open", "investigating", "resolved"]);
const severities = new Set(["sev1", "sev2", "sev3", "sev4"]);
const kinds = new Set(["status_change", "severity_change", "action", "note", "infra_event", "analysis"]);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isIncidentId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function timestamp(value: unknown): value is string {
  return typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function positiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function known(value: unknown, values: ReadonlySet<string>): boolean {
  return typeof value === "string" && values.has(value);
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(nonEmpty);
}

function emptyArray(value: unknown): value is [] {
  return Array.isArray(value) && value.length === 0;
}

function user(value: unknown): value is UserRef {
  return record(value) && isIncidentId(value.id) && typeof value.displayName === "string"
    && (value.avatarUrl === null || typeof value.avatarUrl === "string");
}

function historyEntry(value: unknown): value is IncidentStatusChange {
  return record(value) && known(value.status, statuses) && timestamp(value.at);
}

function summary(value: unknown): value is IncidentSummary {
  return record(value) && isIncidentId(value.id) && nonEmpty(value.title)
    && known(value.status, statuses) && known(value.severity, severities)
    && nonEmpty(value.environmentId) && timestamp(value.startedAt)
    && (value.resolvedAt === null || timestamp(value.resolvedAt))
    && user(value.commander) && strings(value.seedNodeIds);
}

export function readIncidentList(value: unknown): IncidentSummary[] | null {
  if (!Array.isArray(value) || !value.every(summary)) return null;
  if (new Set(value.map((incident) => incident.id.toLowerCase())).size !== value.length) return null;
  return value;
}

export function readIncident(value: unknown, incidentId?: string): IncidentV1 | null {
  if (!record(value) || !positiveInteger(value.version) || !emptyArray(value.participants)
      || !emptyArray(value.runbook) || value.myRole !== null || value.latestAnalysis !== null
      || !Array.isArray(value.statusHistory) || !value.statusHistory.every(historyEntry)
      || !summary(value)) return null;
  if (incidentId !== undefined && value.id.toLowerCase() !== incidentId.toLowerCase()) return null;
  return value as unknown as IncidentV1;
}

export function readTimelineEntry(value: unknown, incidentId: string): TimelineEntry | null {
  if (!record(value) || !isIncidentId(value.id) || !positiveInteger(value.seq)
      || !isIncidentId(value.incidentId) || value.incidentId.toLowerCase() !== incidentId.toLowerCase()
      || !known(value.kind, kinds) || !timestamp(value.occurredAt) || typeof value.summary !== "string"
      || !(value.author === null || user(value.author)) || !strings(value.nodeIds) || !record(value.data)) return null;
  return value as unknown as TimelineEntry;
}

export function readTimeline(value: unknown, incidentId: string): TimelineEntry[] | null {
  if (!Array.isArray(value)) return null;
  const entries: TimelineEntry[] = [];
  for (const item of value) {
    const entry = readTimelineEntry(item, incidentId);
    if (!entry) return null;
    entries.push(entry);
  }
  return entries;
}

function roomPayload(message: unknown, event: string, incidentId: string): Record<string, unknown> | null {
  if (!record(message) || message.event !== event || !timestamp(message.timestamp)
      || !record(message.payload) || !isIncidentId(message.payload.incidentId)
      || message.payload.incidentId.toLowerCase() !== incidentId.toLowerCase()) return null;
  return message.payload;
}

export function readIncidentUpdated(message: unknown, incidentId: string): IncidentV1 | null {
  const payload = roomPayload(message, "incident:updated", incidentId);
  return payload ? readIncident(payload.incident, incidentId) : null;
}

export function readTimelineEntryAdded(message: unknown, incidentId: string): TimelineEntry | null {
  const payload = roomPayload(message, "timeline:entry_added", incidentId);
  return payload ? readTimelineEntry(payload.entry, incidentId) : null;
}
