import type { NewIncident } from "./api.ts";
import type { IncidentSeverity } from "./type.ts";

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
