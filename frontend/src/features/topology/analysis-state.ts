import { ApiError } from "../../services/api.ts";
import { type AnalysisKind, type AnalysisResponse } from "./analysis-api.ts";
import { topologyRevisionOf } from "./state.ts";
import { isTopologyCurrent, type TopologySubscriptionState } from "./subscription.ts";
import type { AnalysisFreshness, CriticalNodeRow, LiveTopologyState } from "./types.ts";

export type AnalysisSlot = {
  pending: boolean;
  result: AnalysisResponse | null;
  obsolete: boolean;
  generation: number | null;
  error: string | null;
  seeds: readonly string[];
};
export type AnalysisState = {
  slots: Record<AnalysisKind, AnalysisSlot>;
  rateLimited: boolean;
};
const kinds: AnalysisKind[] = ["critical_nodes", "blast_radius", "attack_paths"];
const emptySlot = (): AnalysisSlot => ({ pending: false, result: null, obsolete: false, generation: null, error: null, seeds: [] });
export const initialAnalysisState: AnalysisState = {
  slots: { critical_nodes: emptySlot(), blast_radius: emptySlot(), attack_paths: emptySlot() },
  rateLimited: false,
};

export function analysisFreshness(slot: AnalysisSlot, topology: TopologySubscriptionState): AnalysisFreshness | null {
  const result = slot.result;
  if (!result) return null;
  if (result.freshness === "unverifiable") return "unverifiable";
  const graph = topology.graph;
  if (slot.obsolete || slot.generation !== topology.generation || result.freshness === "stale" || !graph || !isTopologyCurrent(topology)
      || result.environmentId !== graph.environmentId || result.topologyRevision !== topologyRevisionOf(graph)) return "stale";
  return "current";
}

export function currentCriticalNodes(slot: AnalysisSlot, topology: TopologySubscriptionState): CriticalNodeRow[] | undefined {
  if (analysisFreshness(slot, topology) !== "current" || !topology.graph) return undefined;
  const nodes = new Map(topology.graph.nodes.map((node) => [node.id, node]));
  return slot.result?.results.criticalNodes?.nodes.flatMap((row) => {
    const node = nodes.get(row.nodeId);
    return node ? [{ id: row.nodeId, label: node.label, status: node.status, score: row.score, reasons: row.reasons }] : [];
  });
}

export function currentImpactedServices(slot: AnalysisSlot, topology: TopologySubscriptionState): number | null {
  const blast = slot.result?.results.blastRadius;
  if (!blast || !topology.graph || analysisFreshness(slot, topology) !== "current") return null;
  const seeds = new Set(blast.seedNodeIds);
  const affected = new Set(blast.affectedNodeIds);
  return topology.graph.nodes.filter((node) => node.kind === "service" && affected.has(node.id) && !seeds.has(node.id)).length;
}

// Validate references only for the exact graph the response claims to describe.
// A stale response may legitimately name nodes no longer present in the UI.
export function analysisMatchesGraph(result: AnalysisResponse, graph: LiveTopologyState): boolean {
  const nodes = new Set(graph.nodes.map((node) => node.id));
  const edges = new Map(graph.edges.map((edge) => [edge.id, edge]));
  const critical = result.results.criticalNodes;
  if (critical && !critical.nodes.every((node) => nodes.has(node.nodeId))) return false;
  const blast = result.results.blastRadius;
  if (blast) {
    const affected = new Set(blast.affectedNodeIds);
    const reached = new Set<string>();
    const seeds = new Set(blast.seedNodeIds);
    if (!blast.affectedNodeIds.every((id) => nodes.has(id))) return false;
    for (const id of blast.affectedEdgeIds) {
      const edge = edges.get(id);
      if (!edge || !["depends_on", "mounts", "runs_on"].includes(edge.kind)
          || !affected.has(edge.source) || !affected.has(edge.target) || seeds.has(edge.source)
          || reached.has(edge.source) || blast.depthByNodeId[edge.source] !== blast.depthByNodeId[edge.target] + 1) return false;
      reached.add(edge.source);
    }
    if (!blast.affectedNodeIds.every((id) => seeds.has(id) || reached.has(id))) return false;
  }
  const attack = result.results.attackPaths;
  return !attack || attack.paths.every((path) => path.nodeIds.every((id) => nodes.has(id))
    && path.edgeIds.every((id, index) => {
      const edge = edges.get(id);
      return edge !== undefined && ["depends_on", "exposes"].includes(edge.kind)
        && edge.source === path.nodeIds[index] && edge.target === path.nodeIds[index + 1];
    }));
}

type Request = (environmentId: string, kind: AnalysisKind, seeds: readonly string[], signal: AbortSignal) => Promise<AnalysisResponse>;
type Schedule = (callback: () => void, delay: number) => () => void;
const scheduleTimeout: Schedule = (callback, delay) => {
  const timer = setTimeout(callback, delay);
  return () => clearTimeout(timer);
};
const AUTO_INTERVAL_MS = 5_000;
const AUTO_SETTLE_MS = 500;
// The API wrapper does not expose Retry-After; the documented ban lasts a minute.
const RATE_LIMIT_MS = 60_000;

export function createAnalysisController(request: Request, publish: (state: AnalysisState) => void,
    handleError: (error: unknown) => void, schedule: Schedule = scheduleTimeout, now = Date.now, autoCritical = true) {
  let state = initialAnalysisState;
  let stopped = false;
  let graph: LiveTopologyState | null = null;
  let key: string | null = null;
  let generation = 0;
  let autoAttempted = false;
  let lastCriticalStart = -Infinity;
  let cancelAuto: (() => void) | null = null;
  let cancelRateLimit: (() => void) | null = null;
  const pending = new Map<AnalysisKind, AbortController>();

  function update(changes: Partial<AnalysisState>) {
    if (stopped) return;
    state = { ...state, ...changes };
    publish(state);
  }
  function slot(kind: AnalysisKind, value: AnalysisSlot) {
    update({ slots: { ...state.slots, [kind]: value } });
  }
  function clearAuto() { cancelAuto?.(); cancelAuto = null; }
  function scheduleCritical() {
    clearAuto();
    if (!autoCritical || stopped || !graph || autoAttempted || state.rateLimited) return;
    cancelAuto = schedule(() => {
      cancelAuto = null;
      void run("critical_nodes", []);
    }, Math.max(AUTO_SETTLE_MS, lastCriticalStart + AUTO_INTERVAL_MS - now()));
  }
  function setTopology(topology: TopologySubscriptionState) {
    if (stopped) return;
    const next = isTopologyCurrent(topology) ? topology.graph : null;
    const nextKey = next ? JSON.stringify([next.environmentId, topologyRevisionOf(next), topology.generation]) : null;
    graph = next;
    generation = topology.generation;
    if (key === nextKey) return;
    key = nextKey;
    autoAttempted = false;
    clearAuto();
    for (const controller of pending.values()) controller.abort();
    pending.clear();
    const slots = { ...state.slots };
    for (const kind of kinds) {
      const old = slots[kind];
      slots[kind] = { ...old, pending: false, obsolete: !!old.result, error: null };
    }
    update({ slots });
    scheduleCritical();
  }
  function rateLimit() {
    clearAuto();
    cancelRateLimit?.();
    update({ rateLimited: true });
    cancelRateLimit = schedule(() => {
      cancelRateLimit = null;
      update({ rateLimited: false });
      scheduleCritical();
    }, RATE_LIMIT_MS);
  }
  async function run(kind: AnalysisKind, seeds: readonly string[]): Promise<boolean> {
    if (stopped || !graph || state.rateLimited || pending.has(kind)) return false;
    if (kind === "critical_nodes" ? seeds.length !== 0 :
        seeds.length === 0 || seeds.length > 50 || new Set(seeds).size !== seeds.length
        || seeds.some((id) => !graph?.nodes.some((node) => node.id === id))) return false;
    if (kind === "critical_nodes") {
      clearAuto();
      autoAttempted = true;
      lastCriticalStart = now();
    }
    const target = graph;
    const selected = [...seeds];
    const requestGeneration = generation;
    const controller = new AbortController();
    pending.set(kind, controller);
    // Do not show the previous result as an answer to a new seed/request.
    slot(kind, { pending: true, result: null, obsolete: false, generation: requestGeneration, error: null, seeds: selected });
    const valid = () => !stopped && pending.get(kind) === controller && !controller.signal.aborted;
    try {
      const result = await request(target.environmentId, kind, selected, controller.signal);
      if (!valid()) return false;
      const obsolete = result.environmentId !== target.environmentId || result.topologyRevision !== topologyRevisionOf(target);
      if (!obsolete && result.freshness === "current" && !analysisMatchesGraph(result, target)) {
        throw new ApiError("INVALID_ANALYSIS_RESPONSE", "Result references unknown topology data", 200);
      }
      slot(kind, { pending: false, result, obsolete, generation: requestGeneration, error: null, seeds: selected });
      return true;
    } catch (error) {
      if (!valid()) return false;
      if (error instanceof ApiError && error.status === 429) rateLimit();
      slot(kind, { pending: false, result: null, obsolete: false, generation: requestGeneration,
        error: error instanceof ApiError ? error.code : "ANALYSIS_FAILED", seeds: selected });
      handleError(error);
      return false;
    } finally {
      if (pending.get(kind) === controller) pending.delete(kind);
    }
  }
  function dispose() {
    stopped = true;
    clearAuto();
    cancelRateLimit?.();
    for (const controller of pending.values()) controller.abort();
    pending.clear();
  }
  return { setTopology, run, dispose };
}
