import type { IncidentV1 } from "./protocol.ts";
import type { TimelineEntry } from "./types.ts";

export type IncidentRoomState = {
  incident: IncidentV1 | null;
  timeline: TimelineEntry[];
};

export const initialIncidentRoomState: IncidentRoomState = { incident: null, timeline: [] };

function sameId(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

// The timeline is append-only. A missing sequence number is not evidence of
// a lost event: sequence numbers are shared across incidents and may have gaps.
export function mergeTimeline(incidentId: string, ...sources: (readonly TimelineEntry[])[]): TimelineEntry[] {
  const entries = new Map<string, TimelineEntry>();
  for (const source of sources) {
    for (const entry of source) {
      if (!sameId(entry.incidentId, incidentId)) continue;
      const id = entry.id.toLowerCase();
      if (!entries.has(id)) entries.set(id, entry);
    }
  }
  return [...entries.values()].sort((a, b) => a.seq - b.seq);
}

// REST can finish after a live update or a mutation response. Never roll back
// the incident version or discard entries received since the REST read began.
// A different incident starts with an independent state.
export function adoptIncidentSnapshot(
  state: IncidentRoomState,
  incident: IncidentV1,
  timeline: readonly TimelineEntry[],
): IncidentRoomState {
  const sameRoom = state.incident !== null && sameId(state.incident.id, incident.id);
  const current = sameRoom ? state.incident : null;
  return {
    incident: current && current.version > incident.version ? current : incident,
    timeline: mergeTimeline(incident.id, timeline, sameRoom ? state.timeline : []),
  };
}

export type IncidentUpdate =
  | { kind: "applied" | "ignored"; state: IncidentRoomState }
  | { kind: "resync"; state: IncidentRoomState };

// Only a contiguous live version can be applied without resynchronization.
// The room controller must buffer live messages while the REST read is pending.
export function applyIncidentUpdate(state: IncidentRoomState, incident: IncidentV1): IncidentUpdate {
  const current = state.incident;
  if (!current) return { kind: "resync", state };
  if (!sameId(current.id, incident.id) || incident.version <= current.version) return { kind: "ignored", state };
  if (incident.version !== current.version + 1) return { kind: "resync", state };
  return { kind: "applied", state: { ...state, incident } };
}

export function applyTimelineEntry(state: IncidentRoomState, entry: TimelineEntry): IncidentRoomState {
  if (!state.incident || !sameId(state.incident.id, entry.incidentId)
      || state.timeline.some((item) => sameId(item.id, entry.id))) return state;
  return { ...state, timeline: mergeTimeline(state.incident.id, state.timeline, [entry]) };
}
