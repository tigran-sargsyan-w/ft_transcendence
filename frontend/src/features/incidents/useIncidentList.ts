import { useCallback, useEffect, useRef, useState } from "react";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { listIncidents } from "./api.ts";
import { createIncidentListController, initialIncidentListState } from "./list-state.ts";

// Mount in the active page, once for all of its incident list consumers.
// Dashboard and Incidents each share one REST snapshot across their cards.
export function useIncidentList() {
  const { handleError } = useUserManagement();
  const [state, setState] = useState(initialIncidentListState);
  const controller = useRef<ReturnType<typeof createIncidentListController> | null>(null);

  useEffect(() => {
    setState(initialIncidentListState);
    const instance = createIncidentListController(
      (signal) => listIncidents({}, signal), setState, handleError,
    );
    controller.current = instance;
    void instance.refresh();
    return () => {
      instance.dispose();
      controller.current = null;
    };
  }, [handleError]);

  const refresh = useCallback(async () => {
    await controller.current?.refresh();
  }, []);

  return { ...state, refresh };
}
