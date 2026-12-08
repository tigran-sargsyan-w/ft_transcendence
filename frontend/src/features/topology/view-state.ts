import { isTopologyCurrent, type TopologySubscriptionState } from "./subscription.ts";
import type { GraphNode, LiveTopologyState } from "./types.ts";
import { countByStatus, getServiceGraph, getServices } from "./utils.ts";

// A projection for the existing service dependency view, never an analysis input.
// Keep the full graph in the shared subscription, including networks and volumes.
export function buildServiceView(graph: LiveTopologyState | null) {
  if (!graph) return { topology: null, services: [], counts: null };
  const topology = getServiceGraph({
    environmentId: graph.environmentId, nodes: graph.nodes, edges: graph.edges,
  });
  const services = getServices(topology.nodes);
  return { topology, services, counts: countByStatus(services) };
}

export function findSelectedService(services: GraphNode[], selectedId: string | undefined) {
  return services.find((service) => service.id === selectedId && service.kind === "service");
}

export function emptyServiceMessage(state: TopologySubscriptionState): string {
  if (state.graph) {
    return isTopologyCurrent(state) ? "No services in the current topology." : "No services in the last known topology.";
  }
  if (state.phase === "connecting" || state.phase === "syncing") return "Waiting for live topology…";
  return "Topology data unavailable.";
}

export function topologyNotice(state: TopologySubscriptionState) {
  const previous = state.graph ? " Showing last known topology." : "";
  if (isTopologyCurrent(state)) {
    return { current: true, message: "Live topology — synchronized with the infrastructure." };
  }
  let message: string;
  switch (state.phase) {
    case "connecting": message = "Connecting to live topology."; break;
    case "syncing": message = "Synchronizing topology."; break;
    case "disconnected": message = "Live connection lost. Reconnecting when possible."; break;
    case "unavailable": message = "Live topology is unavailable."; break;
    case "error": message = "Topology synchronization failed."; break;
    case "ready": message = state.collectorStatus?.stale
      ? "Collector unavailable. Topology may be out of date."
      : "Topology freshness is not confirmed."; break;
  }
  return { current: false, message: message + previous };
}
