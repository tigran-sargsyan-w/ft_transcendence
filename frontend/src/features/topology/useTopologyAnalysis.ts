import { useEffect, useRef, useState } from "react";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { requestAnalysis, type AnalysisKind } from "./analysis-api.ts";
import { createAnalysisController, initialAnalysisState } from "./analysis-state.ts";
import type { TopologySubscriptionState } from "./subscription.ts";

// Only the active analysis consumer owns these requests. No additional socket
// connection or global background analysis traffic on unrelated pages.
export function useTopologyAnalysis(topology: TopologySubscriptionState, autoCritical = true) {
  const { handleError } = useUserManagement();
  const [analysis, setAnalysis] = useState(initialAnalysisState);
  const controller = useRef<ReturnType<typeof createAnalysisController> | null>(null);

  useEffect(() => {
    setAnalysis(initialAnalysisState);
    const instance = createAnalysisController(requestAnalysis, setAnalysis, handleError, undefined, undefined, autoCritical);
    controller.current = instance;
    return () => { instance.dispose(); controller.current = null; };
  }, [handleError, autoCritical]);

  useEffect(() => { controller.current?.setTopology(topology); }, [topology, handleError, autoCritical]);

  function run(kind: AnalysisKind, seeds: readonly string[] = []) {
    const instance = controller.current;
    instance?.setTopology(topology);
    return instance?.run(kind, seeds);
  }
  return { analysis, run };
}
