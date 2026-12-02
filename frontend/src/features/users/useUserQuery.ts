import { useEffect, useMemo, useState } from "react";
import { useUserManagement } from "./UserManagementContext";

type Query<T> = {
  key: string;
  request: (key: string, signal: AbortSignal) => Promise<T>;
  delay: number;
  attempt: number;
  revision: string;
  handleError: (error: unknown) => void;
};

type QueryResult<T> = { query: Query<T>; data?: T; error?: Error };

// Each query instance has its own identity, even when returning to an earlier
// search term. Abort prevents old responses from replacing new ones.
export function useUserQuery<T>(key: string, request: (key: string, signal: AbortSignal) => Promise<T>, delay = 0, revision = "") {
  const { handleError } = useUserManagement();
  const [result, setResult] = useState<QueryResult<T> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const query = useMemo<Query<T>>(
    () => ({ key, request, delay, attempt, revision, handleError }),
    [key, request, delay, attempt, revision, handleError],
  );
  useEffect(() => {
    if (!query.key) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data = await query.request(query.key, controller.signal);
        if (!controller.signal.aborted) setResult({ query, data });
      } catch (error) {
        if (controller.signal.aborted) return;
        query.handleError(error);
        setResult({ query, error: error instanceof Error ? error : new Error("Request failed.") });
      }
    }, query.delay);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query]);
  const current = key && result?.query === query ? result : null;
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(key && !current),
    retry: () => setAttempt((value) => value + 1),
  };
}
