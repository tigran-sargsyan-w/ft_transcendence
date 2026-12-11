import type { IncidentSummary } from "./types.ts";

export type IncidentListState = {
  phase: "loading" | "refreshing" | "ready" | "error";
  // null means no successful load; an empty array is an authoritative empty list.
  incidents: IncidentSummary[] | null;
  error: string | null;
};

export const initialIncidentListState: IncidentListState = {
  phase: "loading", incidents: null, error: null,
};

type LoadIncidents = (signal: AbortSignal) => Promise<IncidentSummary[]>;

// One controller per active list consumer. The API has no incident-created
// event, so refresh on navigation and after successful mutations, not by
// inventing a socket subscription or silently polling unrelated pages.
export function createIncidentListController(
  load: LoadIncidents,
  publish: (state: IncidentListState) => void,
  handleError: (error: unknown) => void,
) {
  let state = initialIncidentListState;
  let pending: AbortController | null = null;
  let disposed = false;

  function update(changes: Partial<IncidentListState>) {
    state = { ...state, ...changes };
    publish(state);
  }

  async function refresh() {
    if (disposed) return;
    pending?.abort();
    const request = new AbortController();
    pending = request;
    const current = () => !disposed && pending === request && !request.signal.aborted;
    update({ phase: state.incidents === null ? "loading" : "refreshing", error: null });
    try {
      const incidents = await load(request.signal);
      if (!current()) return;
      update({ phase: "ready", incidents, error: null });
    } catch (error) {
      if (!current()) return;
      update({ phase: "error", error: error instanceof Error ? error.message : "Cannot load incidents." });
      handleError(error);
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
