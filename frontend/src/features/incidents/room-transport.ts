type Listener = (value: unknown) => void;
type Ack = (error: unknown, response: unknown) => void;

export interface IncidentRoomTransport {
  readonly connected: boolean;
  readonly active: boolean;
  on(event: string, listener: Listener): void;
  off(event: string, listener: Listener): void;
  join(incidentId: string, callback: Ack): void;
  leave(incidentId: string): void;
}

interface RoomSocket {
  readonly connected: boolean;
  readonly active: boolean;
  readonly id: string | undefined;
  on(event: string, listener: Listener): unknown;
  off(event: string, listener: Listener): unknown;
  timeout(ms: number): {
    emit(event: string, payload: { incidentId: string }, callback: Ack): unknown;
  };
}

// Ownership is scoped to the shared socket and room. A late acknowledgement
// from a disposed controller must not leave the room of its replacement (for
// example, after React remounts the same route).
const owners = new WeakMap<RoomSocket, Map<string, object>>();

function joinedRoom(response: unknown, incidentId: string): boolean {
  if (!response || typeof response !== "object" || !("data" in response)) return false;
  const data = response.data;
  return !!data && typeof data === "object" && "incidentId" in data
    && typeof data.incidentId === "string" && data.incidentId.toLowerCase() === incidentId;
}

export function createIncidentRoomTransport(socket: RoomSocket): IncidentRoomTransport {
  const rooms = owners.get(socket) ?? new Map<string, object>();
  owners.set(socket, rooms);
  const owner = {};

  function leave(incidentId: string) {
    if (socket.connected) socket.timeout(5_000).emit("incident:leave", { incidentId }, () => {});
  }

  return {
    get connected() { return socket.connected; },
    get active() { return socket.active; },
    on: (event, listener) => { socket.on(event, listener); },
    off: (event, listener) => { socket.off(event, listener); },
    join(incidentId, callback) {
      if (!socket.connected) { callback(new Error("Disconnected"), null); return; }
      const id = incidentId.toLowerCase();
      rooms.set(id, owner);
      const connectionId = socket.id;
      socket.timeout(5_000).emit("incident:join", { incidentId: id }, (error, response) => {
        // If a join finished after a leave, clean up only when nobody now
        // owns this room on the same connection. Never enqueue offline commands.
        if (!error && joinedRoom(response, id) && !rooms.has(id) && socket.id === connectionId) leave(id);
        callback(error, response);
      });
    },
    leave(incidentId) {
      const id = incidentId.toLowerCase();
      if (rooms.get(id) !== owner) return;
      rooms.delete(id);
      leave(id);
    },
  };
}
