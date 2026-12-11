import type { IncidentChanges, NewIncident } from "./api.ts";
import type { Incident, IncidentSeverity, IncidentStatus } from "./types.ts";

import { isIncidentId } from "./protocol.ts";

export const INCIDENT_STATUSES = ["open", "investigating", "resolved"] as const;
export const INCIDENT_SEVERITIES = ["sev1", "sev2", "sev3", "sev4"] as const;
export const MAX_INCIDENT_SEEDS = 50;

// PostgreSQL text cannot contain NUL or an unpaired UTF-16 surrogate.
export function isPlainText(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code === 0 || (character.length === 1 && code >= 0xd800 && code <= 0xdfff)) return false;
  }
  return true;
}

type CreationDraft = {
  title: string;
  severity: IncidentSeverity;
  environmentId: string;
  seedNodeIds: readonly string[];
};

type CreationTopology = { environmentId: string; nodes: readonly { id: string }[] };
type CreationValidation = { ok: true; payload: NewIncident } | { ok: false; error: string };

// The caller passes only a current topology. Never substitute fixture IDs or
// silently move the selected seeds to another environment after a reconnect.
export function validateIncidentCreation(draft: CreationDraft, topology: CreationTopology | null): CreationValidation {
  const title = draft.title.trim();
  if (!title || title.length > 200 || !isPlainText(title)) {
    return { ok: false, error: "Enter a valid incident title (1–200 characters)." };
  }
  if (!INCIDENT_SEVERITIES.includes(draft.severity)) return { ok: false, error: "Select a valid severity." };
  if (!topology) return { ok: false, error: "Wait for current topology before creating an incident." };
  if (draft.environmentId !== topology.environmentId) {
    return { ok: false, error: "The environment changed. Select the origin nodes again." };
  }
  const seedNodeIds = [...new Set(draft.seedNodeIds)];
  if (!seedNodeIds.length || seedNodeIds.length > MAX_INCIDENT_SEEDS) {
    return { ok: false, error: "Select between 1 and 50 origin nodes." };
  }
  const available = new Set(topology.nodes.map((node) => node.id));
  if (seedNodeIds.some((id) => !available.has(id))) {
    return { ok: false, error: "Some origin nodes are no longer available. Update your selection." };
  }
  return { ok: true, payload: { title, severity: draft.severity, environmentId: topology.environmentId, seedNodeIds } };
}

export type IncidentEditDraft = {
  title: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  commanderId: string;
};

type EditValidation = { ok: true; payload: IncidentChanges } | { ok: false; error: string };

// The base is the incident the editor actually displayed when it opened.
// Never substitute a newer version while retaining edits made against an old one.
export function validateIncidentEdit(base: Incident, draft: IncidentEditDraft): EditValidation {
  const title = draft.title.trim();
  if (!title || title.length > 200 || !isPlainText(title)) return { ok: false, error: "Enter a valid incident title (1–200 characters)." };
  if (!INCIDENT_SEVERITIES.includes(draft.severity)) return { ok: false, error: "Select a valid severity." };
  if (!INCIDENT_STATUSES.includes(draft.status)) return { ok: false, error: "Select a valid status." };
  if (!isIncidentId(draft.commanderId)) return { ok: false, error: "Select a valid commander." };
  const changes: IncidentChanges = { version: base.version };
  if (title !== base.title) changes.title = title;
  if (draft.severity !== base.severity) changes.severity = draft.severity;
  if (draft.status !== base.status) changes.status = draft.status;
  if (draft.commanderId.toLowerCase() !== base.commander.id.toLowerCase()) changes.commanderId = draft.commanderId;
  if (Object.keys(changes).length === 1) return { ok: false, error: "No changes to save." };
  return { ok: true, payload: changes };
}

export function validateIncidentNote(value: string): { ok: true; body: string } | { ok: false; error: string } {
  const body = value.trim();
  if (!body || body.length > 2000 || !isPlainText(body)) {
    return { ok: false, error: "Enter a valid note (1–2000 characters)." };
  }
  return { ok: true, body };
}
