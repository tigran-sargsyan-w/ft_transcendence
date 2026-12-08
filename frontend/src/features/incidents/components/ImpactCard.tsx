import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { extractTime } from "@/lib/date";
import { cn } from "@/lib/utils";
import { TopologyCanvas } from "@/features/topology/TopologyCanvas";
import type {
  AnalysisFreshness,
  BlastRadiusAnalysis,
  TopologySnapshot,
} from "@/features/topology/types";
import {
  getDownServices,
  getHealthyServices,
  getImpactedServices,
  getServiceGraph,
} from "@/features/topology/utils";

interface ImpactCardProps {
  topology: TopologySnapshot;
  analysis: BlastRadiusAnalysis;
}

const freshnessBadges: Record<
  AnalysisFreshness,
  { label: string; variant: "healthy" | "degraded" | "unknown" }
> = {
  current: { label: "Current", variant: "healthy" },
  stale: { label: "Stale", variant: "degraded" },
  unverifiable: { label: "Unverifiable", variant: "unknown" },
};

const legend = [
  { label: "Origin", className: "bg-health-down" },
  { label: "Impacted", className: "bg-health-degraded" },
  { label: "Unaffected", className: "border border-muted-foreground" },
];

export const ImpactCard = ({ topology, analysis }: ImpactCardProps) => {
  const serviceGraph = useMemo(() => getServiceGraph(topology), [topology]);
  const { blastRadius } = analysis.results;
  const freshness = freshnessBadges[analysis.freshness];

  const seedLabels = topology.nodes
    .filter((node) => blastRadius.seedNodeIds.includes(node.id))
    .map((node) => node.label)
    .join(", ");

  const impacted = getImpactedServices(topology, analysis);

  const stats = [
    {
      label: "Services down",
      value: getDownServices(serviceGraph).length,
      className: "text-health-down",
    },
    {
      label: "Services impacted",
      value: impacted ? impacted.length : "—",
      className: "text-health-degraded",
    },
    {
      label: "Healthy",
      value: getHealthyServices(serviceGraph).length,
      className: "text-health-healthy",
    },
  ];

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>Impact</CardTitle>
        <CardDescription>
          Live topology · blast radius from{" "}
          <strong className="text-foreground">{seedLabels}</strong> · computed{" "}
          {extractTime(analysis.analyzedAt)}
        </CardDescription>
        <CardAction>
          <Badge variant={freshness.variant}>{freshness.label}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3.5">
        <div className="overflow-hidden rounded-lg border">
          <TopologyCanvas
            topology={serviceGraph}
            blastRadius={blastRadius}
            height={320}
          />
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {legend.map((item) => (
            <span key={item.label} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={cn("size-2.5 rounded-xs", item.className)}
              />
              {item.label}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-lg border px-3 py-2.5">
              <div className="text-xs text-muted-foreground">{stat.label}</div>
              <div className={cn("text-2xl font-semibold", stat.className)}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};
