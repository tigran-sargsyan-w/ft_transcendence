import { useEffect, useState } from "react";
import { useUserManagement } from "./UserManagementContext";

type QueryResult<T> = { key: string; data?: T; error?: Error };

// The query key prevents a previous result from flashing during navigation or
// rapid typing; abort also prevents old responses from replacing new ones.
export function useUserQuery<T>(key: string, request: (key: string, signal: AbortSignal) => Promise<T>, delay = 0) {
  const { handleError } = useUserManagement();
  const [result, setResult] = useState<QueryResult<T> | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setResult(null);
    if (!key) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data = await request(key, controller.signal);
        if (!controller.signal.aborted) setResult({ key, data });
      } catch (error) {
        if (controller.signal.aborted) return;
        handleError(error);
        setResult({ key, error: error instanceof Error ? error : new Error("Request failed.") });
      }
    }, delay);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [key, request, delay, attempt, handleError]);
  const current = key && result?.key === key ? result : null;
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(key && !current),
    retry: () => { setResult(null); setAttempt((value) => value + 1); },
  };
}
