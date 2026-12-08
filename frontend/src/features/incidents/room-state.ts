import { ApiError } from "../../services/api.ts";
import { readIncident, type IncidentV1 } from "./protocol.ts";
import type { IncidentChanges } from "./api.ts";
import { adoptIncidentSnapshot, applyTimelineEntry, initialIncidentRoomState, type IncidentRoomState } from "./state.ts";
import type { TimelineEntry } from "./type.ts";
import { validateIncidentNote } from "./validation.ts";

export type IncidentRoomLoadState = IncidentRoomState & {
  phase: "loading" | "refreshing" | "ready" | "not-found" | "error";
  error: string | null;
};

export const initialIncidentRoomLoadState: IncidentRoomLoadState = {
  ...initialIncidentRoomState, phase: "loading", error: null,
};

export type IncidentSaveResult =
  | { kind: "saved" | "cancelled" }
  | { kind: "conflict" | "error"; message: string };

export type IncidentNoteResult =
  | { kind: "saved" | "cancelled" }
  | { kind: "uncertain" | "error"; message: string };

function isUncertainMutation(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status === 0
    || (error.status >= 200 && error.status < 300) || error.status >= 500;
}

interface RoomApi {
  getIncident: (id: string, signal: AbortSignal) => Promise<IncidentV1>;
  getTimeline: (id: string, signal: AbortSignal) => Promise<TimelineEntry[]>;
  updateIncident: (id: string, changes: IncidentChanges, signal: AbortSignal) => Promise<IncidentV1>;
  addNote: (id: string, body: string, signal: AbortSignal) => Promise<TimelineEntry>;
}

// A controller belongs to exactly one incident. The eventual room subscription
// can drive refresh through the same reconciliation path.
export function createIncidentRoomController(
  incidentId: string,
  api: RoomApi,
  publish: (state: IncidentRoomLoadState) => void,
  handleError: (error: unknown) => void,
) {
  let state = initialIncidentRoomLoadState;
  let pending: AbortController | null = null;
  let disposed = false;
  let mutation: AbortController | null = null;

  function update(changes: Partial<IncidentRoomLoadState>) {
    state = { ...state, ...changes };
    publish(state);
  }

  async function refresh() {
    if (disposed) return;
    pending?.abort();
    const request = new AbortController();
    pending = request;
    const current = () => !disposed && pending === request && !request.signal.aborted;
    update({ phase: state.incident === null ? "loading" : "refreshing", error: null });
    try {
      const [incident, timeline] = await Promise.all([
        api.getIncident(incidentId, request.signal), api.getTimeline(incidentId, request.signal),
      ]);
      if (!current()) return;
      update({ ...adoptIncidentSnapshot(state, incident, timeline), phase: "ready", error: null });
    } catch (error) {
      if (!current()) return;
      // Cancel the other read if either request failed.
      request.abort();
      if (error instanceof ApiError && error.status === 404 && error.code === "INCIDENT_NOT_FOUND") {
        update({ ...initialIncidentRoomState, phase: "not-found", error: null });
      } else {
        update({ phase: "error", error: error instanceof Error ? error.message : "Cannot load incident." });
        handleError(error);
      }
    } finally {
      if (pending === request) pending = null;
    }
  }

  async function save(changes: IncidentChanges): Promise<IncidentSaveResult> {
    if (disposed) return { kind: "cancelled" };
    if (mutation || pending || state.phase !== "ready" || !state.incident) {
      return { kind: "error", message: "Wait for the current incident operation to finish." };
    }
    if (changes.version !== state.incident.version) {
      return { kind: "conflict", message: "The incident changed. Review the current values before saving again." };
    }
    const request = new AbortController();
    mutation = request;
    const current = () => !disposed && mutation === request && !request.signal.aborted;
    try {
      const incident = await api.updateIncident(incidentId, changes, request.signal);
      if (!current()) return { kind: "cancelled" };
      update(adoptIncidentSnapshot(state, incident, []));
      // PATCH returns the incident, not its new timeline entries.
      await refresh();
      return current() ? { kind: "saved" } : { kind: "cancelled" };
    } catch (error) {
      if (!current()) return { kind: "cancelled" };
      if (error instanceof ApiError && error.status === 409 && error.code === "INCIDENT_VERSION_CONFLICT") {
        const incident = readIncident(error.details, incidentId);
        if (incident) update(adoptIncidentSnapshot(state, incident, []));
        await refresh();
        return current() ? { kind: "conflict", message: "Another update changed this incident. Review the current values before saving again." } : { kind: "cancelled" };
      }
      handleError(error);
      const message = error instanceof Error ? error.message : "Cannot update incident.";
      const uncertain = isUncertainMutation(error);
      if (uncertain || (error instanceof ApiError && error.status === 404)) await refresh();
      if (!current()) return { kind: "cancelled" };
      return { kind: uncertain ? "conflict" : "error", message: uncertain
        ? `${message} The update may have succeeded. Review the current values before saving again.` : message };
    } finally {
      if (mutation === request) mutation = null;
    }
  }

  async function postNote(value: string): Promise<IncidentNoteResult> {
    if (disposed) return { kind: "cancelled" };
    if (mutation || pending || state.phase !== "ready" || !state.incident) {
      return { kind: "error", message: "Wait for the current incident operation to finish." };
    }
    const note = validateIncidentNote(value);
    if (!note.ok) return { kind: "error", message: note.error };
    const request = new AbortController();
    mutation = request;
    const current = () => !disposed && mutation === request && !request.signal.aborted;
    try {
      const entry = await api.addNote(incidentId, note.body, request.signal);
      if (!current()) return { kind: "cancelled" };
      if (entry.kind !== "note" || entry.incidentId.toLowerCase() !== incidentId.toLowerCase()) {
        throw new ApiError("INVALID_INCIDENT_RESPONSE", "Invalid note response", 201);
      }
      // A note does not change the incident version. The same entry may also
      // arrive from the room subscription; reconcile it by ID, never by text.
      update(applyTimelineEntry(state, entry));
      return { kind: "saved" };
    } catch (error) {
      if (!current()) return { kind: "cancelled" };
      handleError(error);
      const uncertain = isUncertainMutation(error);
      const message = error instanceof Error ? error.message : "Cannot add note.";
      if (uncertain || (error instanceof ApiError && error.status === 404)) await refresh();
      if (!current()) return { kind: "cancelled" };
      return { kind: uncertain ? "uncertain" : "error", message: uncertain
        ? `${message} The note may have been saved. Check the timeline before posting another note.` : message };
    } finally {
      if (mutation === request) mutation = null;
    }
  }

  function dispose() {
    disposed = true;
    pending?.abort();
    pending = null;
    mutation?.abort();
    mutation = null;
  }

  return { refresh, save, postNote, dispose };
}
