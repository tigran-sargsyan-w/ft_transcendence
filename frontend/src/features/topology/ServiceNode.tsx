import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";

import { cn } from "@/lib/utils";
import type { NodeKind, NodeStatus } from "./types";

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

function describe(data: ServiceNodeData): string {
  if (data.impact?.role === "origin") return `${data.status} · origin`;
  if (data.impact?.role === "impacted") {
    const depth = `impacted · depth ${data.impact.depth}`;
    return data.status in worseThanImpacted
      ? `${data.status} · ${depth}`
      : depth;
  }
  return data.status;
}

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
      className={cn(
        "min-w-36 rounded-md border bg-muted px-3 py-2 text-xs text-card-foreground shadow-md",
        !highlighted && ["border-l-4 border-border", styles.border],
        impactClasses(data),
        selected && "ring-2 ring-primary",
      )}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="opacity-0!"
        isConnectable={false}
      />
      <div className="flex items-center gap-2 font-semibold">
        <span className={cn("size-2 shrink-0 rounded-full", styles.dot)} />
        {data.label}
      </div>
      <div className="mt-0.5 text-muted-foreground">{describe(data)}</div>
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
