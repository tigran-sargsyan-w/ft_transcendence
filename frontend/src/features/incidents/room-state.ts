import { ApiError } from "../../services/api.ts";
import { readIncident, readIncidentUpdated, readTimelineEntryAdded, type IncidentV1 } from "./protocol.ts";
import type { IncidentChanges } from "./api.ts";
import { adoptIncidentSnapshot, applyIncidentUpdate, applyTimelineEntry, initialIncidentRoomState, type IncidentRoomState } from "./state.ts";
import type { TimelineEntry } from "./types.ts";
import { validateIncidentNote } from "./validation.ts";
import type { IncidentRoomTransport } from "./room-transport.ts";

export type IncidentRoomLoadState = IncidentRoomState & {
  phase: "loading" | "refreshing" | "joining" | "ready" | "disconnected" | "unavailable" | "not-found" | "error";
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

type RoomEvent = { kind: "incident"; incident: IncidentV1 } | { kind: "entry"; entry: TimelineEntry };
const MAX_BUFFERED_EVENTS = 1000;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// A socket may still receive events from another incident while a leave is
// processed. Ignore those events rather than treating them as protocol errors.
function otherRoom(message: unknown, incidentId: string): boolean {
  return record(message) && record(message.payload) && typeof message.payload.incidentId === "string"
    && message.payload.incidentId.toLowerCase() !== incidentId.toLowerCase();
}

// One controller per detail route. The optional transport is supplied by the
// authenticated application; REST-only controller tests need no socket.
export function createIncidentRoomController(
  incidentId: string,
  api: RoomApi,
  publish: (state: IncidentRoomLoadState) => void,
  handleError: (error: unknown) => void,
  transport?: IncidentRoomTransport,
) {
  let state = initialIncidentRoomLoadState;
  let pending: AbortController | null = null;
  let disposed = false;
  let mutation: AbortController | null = null;
  let joined = false;
  let joining: object | null = null;
  let buffered: RoomEvent[] = [];
  let invalidBuffered = false;

  function clearBuffer() {
    buffered = [];
    invalidBuffered = false;
  }

  function buffer(event: RoomEvent) {
    if (buffered.length >= MAX_BUFFERED_EVENTS) {
      clearBuffer();
      invalidBuffered = true;
    }
    buffered.push(event);
  }

  function update(changes: Partial<IncidentRoomLoadState>) {
    state = { ...state, ...changes };
    publish(state);
  }

  async function refresh() {
    if (disposed) return;
    if (transport && (!joined || !transport.connected)) {
      if (transport.connected) beginJoin();
      return;
    }
    pending?.abort();
    const request = new AbortController();
    pending = request;
    const current = () => !disposed && pending === request && !request.signal.aborted;
    update({ phase: state.incident === null ? "loading" : "refreshing", error: null });
    try {
      // A newer event may race the first REST snapshot. A second read can
      // close a remaining version gap; bound retries if the server disagrees.
      for (let attempt = 0; attempt < 2; attempt++) {
        const [incident, timeline] = await Promise.all([
          api.getIncident(incidentId, request.signal), api.getTimeline(incidentId, request.signal),
        ]);
        if (!current()) return;
        let next = adoptIncidentSnapshot(state, incident, timeline);
        const events = buffered;
        let resync = invalidBuffered;
        clearBuffer();
        const updates = events.flatMap((event) => event.kind === "incident" ? [event.incident] : [])
          .sort((a, b) => a.version - b.version);
        for (const live of updates) {
          const result = applyIncidentUpdate(next, live);
          if (result.kind === "resync") {
            resync = true;
            buffer({ kind: "incident", incident: live });
          } else next = result.state;
        }
        for (const event of events) {
          if (event.kind === "entry") next = applyTimelineEntry(next, event.entry);
        }
        if (!resync) {
          update({ ...next, phase: "ready", error: null });
          return;
        }
        update(next);
      }
      clearBuffer();
      update({ phase: "error", error: "Incident synchronization incomplete. Refresh to try again." });
    } catch (error) {
      if (!current()) return;
      // Cancel the other read if either request failed.
      request.abort();
      clearBuffer();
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

  function beginJoin() {
    if (disposed || !transport?.connected || joining || joined) return;
    const attempt = {};
    joining = attempt;
    clearBuffer();
    update({ phase: "joining", error: null });
    transport.join(incidentId, (error, response) => {
      if (disposed || joining !== attempt || !transport.connected) return;
      joining = null;
      if (!error && record(response) && record(response.data) && typeof response.data.incidentId === "string"
          && response.data.incidentId.toLowerCase() === incidentId.toLowerCase()) {
        joined = true;
        void refresh();
        return;
      }
      clearBuffer();
      const failure = record(response) && record(response.error) ? response.error : null;
      const code = error ? "INCIDENT_JOIN_TIMEOUT" : typeof failure?.code === "string" ? failure.code : "INVALID_INCIDENT_JOIN_RESPONSE";
      if (code === "INCIDENT_NOT_FOUND") {
        update({ ...initialIncidentRoomState, phase: "not-found", error: null });
      } else {
        update({ phase: "error", error: `Cannot join incident room (${code}). Refresh to retry.` });
        if (code === "UNAUTHORIZED") handleError(new ApiError(code, "Session expired", 401));
      }
    });
  }

  function loseConnection(phase: "disconnected" | "unavailable") {
    if (disposed) return;
    joined = false;
    joining = null;
    pending?.abort();
    pending = null;
    clearBuffer();
    // Do not abort a write just because the socket disconnected. Its REST
    // response may still arrive; the next join will reconcile committed data.
    update({ phase, error: null });
  }

  function onConnect() { beginJoin(); }
  function onDisconnect() { loseConnection("disconnected"); }
  function onConnectError() { loseConnection(transport?.active ? "disconnected" : "unavailable"); }

  function receive(message: unknown, kind: RoomEvent["kind"]) {
    if (disposed || !transport?.connected || (!joining && !joined) || otherRoom(message, incidentId)) return;
    if (!joining && !pending && state.phase !== "ready") return;
    const incident = kind === "incident" ? readIncidentUpdated(message, incidentId) : null;
    const entry = kind === "entry" ? readTimelineEntryAdded(message, incidentId) : null;
    const event: RoomEvent | null = incident ? { kind: "incident", incident } : entry ? { kind: "entry", entry } : null;
    if (joining || pending) {
      if (event) buffer(event);
      else invalidBuffered = true;
      return;
    }
    if (!event) { void refresh(); return; }
    if (event.kind === "entry") {
      const next = applyTimelineEntry(state, event.entry);
      if (next !== state) update(next);
    } else {
      const result = applyIncidentUpdate(state, event.incident);
      if (result.kind === "applied") update(result.state);
      if (result.kind === "resync") {
        buffer(event);
        void refresh();
      }
    }
  }

  const listeners: [string, (value: unknown) => void][] = [
    ["connect", onConnect], ["disconnect", onDisconnect], ["connect_error", onConnectError],
    ["incident:updated", (message) => receive(message, "incident")],
    ["timeline:entry_added", (message) => receive(message, "entry")],
  ];

  // Install listeners before joining: the server can broadcast before the
  // acknowledgement or while the two REST reads are in flight.
  if (transport) {
    for (const [event, listener] of listeners) transport.on(event, listener);
    if (transport.connected) beginJoin();
    else update({ phase: "disconnected", error: null });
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
    if (transport) {
      for (const [event, listener] of listeners) transport.off(event, listener);
      transport.leave(incidentId);
    }
    joining = null;
    joined = false;
    clearBuffer();
    pending?.abort();
    pending = null;
    mutation?.abort();
    mutation = null;
  }

  return { refresh, save, postNote, dispose };
}
