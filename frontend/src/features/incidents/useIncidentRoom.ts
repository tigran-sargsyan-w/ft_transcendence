import { useCallback, useEffect, useRef, useState } from "react";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { addNote, getIncident, getTimeline, updateIncident, type IncidentChanges } from "./api.ts";
import { createIncidentRoomController, initialIncidentRoomLoadState } from "./room-state.ts";

// The detail route keys its consumer by incident ID, so a change of room
// unmounts the previous controller and clears its state and requests.
export function useIncidentRoom(incidentId: string) {
  const { handleError } = useUserManagement();
  const [state, setState] = useState(initialIncidentRoomLoadState);
  const controller = useRef<ReturnType<typeof createIncidentRoomController> | null>(null);

  useEffect(() => {
    setState(initialIncidentRoomLoadState);
    const instance = createIncidentRoomController(incidentId, {
      getIncident,
      updateIncident,
      addNote,
      getTimeline: (id, signal) => getTimeline(id, { order: "asc" }, signal),
    }, setState, handleError);
    controller.current = instance;
    void instance.refresh();
    return () => {
      instance.dispose();
      controller.current = null;
    };
  }, [incidentId, handleError]);

  const refresh = useCallback(async () => {
    await controller.current?.refresh();
  }, []);

  const save = useCallback(async (changes: IncidentChanges) => {
    return await controller.current?.save(changes) ?? { kind: "cancelled" as const };
  }, []);

  const postNote = useCallback(async (body: string) => {
    return await controller.current?.postNote(body) ?? { kind: "cancelled" as const };
  }, []);

  return { ...state, refresh, save, postNote };
}
