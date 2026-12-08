import { ApiError } from "../../services/api.ts";
import type { IncidentV1 } from "./protocol.ts";
import { adoptIncidentSnapshot, initialIncidentRoomState, type IncidentRoomState } from "./state.ts";
import type { TimelineEntry } from "./type.ts";

export type IncidentRoomLoadState = IncidentRoomState & {
  phase: "loading" | "refreshing" | "ready" | "not-found" | "error";
  error: string | null;
};

export const initialIncidentRoomLoadState: IncidentRoomLoadState = {
  ...initialIncidentRoomState, phase: "loading", error: null,
};

interface RoomApi {
  getIncident: (id: string, signal: AbortSignal) => Promise<IncidentV1>;
  getTimeline: (id: string, signal: AbortSignal) => Promise<TimelineEntry[]>;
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

  function dispose() {
    disposed = true;
    pending?.abort();
    pending = null;
  }

  return { refresh, dispose };
}
