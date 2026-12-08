import type { GraphNode, NodeStatus } from "../topology/types.ts";
import { STATUS_ORDER } from "../topology/utils.ts";
import { buildServiceView, emptyServiceMessage, topologyNotice } from "../topology/view-state.ts";
import type { TopologySubscriptionState } from "../topology/subscription.ts";

export function dashboardServiceView(topology: TopologySubscriptionState) {
  const { services, counts } = buildServiceView(topology.graph);
  return {
    services, counts,
    total: counts ? services.length : null,
    down: counts?.down ?? null,
    notice: topologyNotice(topology),
    emptyMessage: emptyServiceMessage(topology),
  };
}

export function serviceHealthFilter(services: GraphNode[], counts: Record<NodeStatus, number>, selected: NodeStatus | null) {
  return {
    // Keep an active filter visible even when the last matching service recovers.
    filters: [null, ...STATUS_ORDER].map((status) => ({ status, count: status === null ? services.length : counts[status] })),
    visible: selected === null ? services : services.filter((service) => service.status === selected),
  };
}
