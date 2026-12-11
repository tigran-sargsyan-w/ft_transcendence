import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";

import { cn } from "@/lib/utils";
import type { NodeKind, NodeStatus } from "../types";
import { GRAPH_NODE_HEIGHT, GRAPH_NODE_WIDTH, nodeKindLabels, shortNodeLabel } from "../graph-presentation";

export type ImpactRole = "origin" | "impacted" | "unaffected";

export type ServiceNodeData = {
  label: string;
  kind: NodeKind;
  status: NodeStatus;
  impact?: { role: ImpactRole; depth?: number };
};

const impactStyles: Record<ImpactRole, string> = {
  origin:
    "border-2 border-health-down bg-health-down/10 ring-[6px] ring-health-down/15",
  impacted: "border-2 border-health-degraded bg-health-degraded/10",
  unaffected: "opacity-60",
};

const worseThanImpacted: Partial<Record<NodeStatus, string>> = {
  down: "border-2 border-health-down bg-health-down/10",
  compromised: "border-2 border-health-compromised bg-health-compromised/10",
};

function impactClasses(data: ServiceNodeData): string | undefined {
  if (!data.impact) return undefined;
  if (data.impact.role === "impacted")
    return worseThanImpacted[data.status] ?? impactStyles.impacted;
  return impactStyles[data.impact.role];
}

function describeImpact(data: ServiceNodeData): string | undefined {
  if (data.impact?.role === "origin") return "Origin";
  if (data.impact?.role === "impacted") return `Impacted · depth ${data.impact.depth}`;
  if (data.impact?.role === "unaffected") return "Unaffected";
}

const kindStyles: Record<NodeKind, string> = {
  service: "text-sky-400", network: "text-cyan-400", volume: "text-violet-400",
  host: "text-orange-400", external: "text-zinc-400",
};

export type ServiceFlowNode = Node<ServiceNodeData, "service">;

const statusStyles: Record<NodeStatus, { border: string; dot: string }> = {
  healthy: { border: "border-l-health-healthy", dot: "bg-health-healthy" },
  degraded: { border: "border-l-health-degraded", dot: "bg-health-degraded" },
  down: { border: "border-l-health-down", dot: "bg-health-down" },
  unknown: { border: "border-l-health-unknown", dot: "bg-health-unknown" },
  compromised: {
    border: "border-l-health-compromised",
    dot: "bg-health-compromised",
  },
};

function ServiceNodeComponent({ data, selected }: NodeProps<ServiceFlowNode>) {
  const styles = statusStyles[data.status];
  const highlighted =
    data.impact?.role === "origin" || data.impact?.role === "impacted";

  return (
    <div
      style={{ width: GRAPH_NODE_WIDTH, height: GRAPH_NODE_HEIGHT }}
      title={`${data.label} · ${nodeKindLabels[data.kind]} · ${data.status}`}
      className={cn(
        "box-border flex flex-col justify-center rounded-md border bg-muted px-2 py-1 text-xs leading-tight text-card-foreground shadow-md",
        !highlighted && ["border-l-4 border-border", styles.border],
        impactClasses(data),
        selected && "outline-2 outline-offset-2 outline-primary",
      )}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="opacity-0!"
        isConnectable={false}
      />
      <div className="flex min-w-0 items-center gap-1.5 font-semibold">
        <span className={cn("size-2 shrink-0 rounded-full", styles.dot)} />
        <span className="min-w-0 truncate">{shortNodeLabel(data.label)}</span>
      </div>
      <div className="truncate text-muted-foreground"><span className={kindStyles[data.kind]}>{nodeKindLabels[data.kind]}</span> · {data.status}</div>
      {data.impact && <div className="truncate text-muted-foreground">{describeImpact(data)}</div>}
      <Handle
        type="source"
        position={Position.Bottom}
        className="opacity-0!"
        isConnectable={false}
      />
    </div>
  );
}

export const ServiceNode = memo(ServiceNodeComponent);
