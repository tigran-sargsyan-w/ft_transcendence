import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { TopologyCanvas } from "@/features/topology/TopologyCanvas";
import { useTopology } from "@/features/topology/TopologyContext";
import { useTopologyAnalysis } from "@/features/topology/useTopologyAnalysis";
import type { AnalysisFreshness } from "@/features/topology/types";
import type { IncidentSummary } from "../type";
import { incidentImpactView } from "../impact-state";

interface ImpactCardProps {
  incident: IncidentSummary;
  disabled: boolean;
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
  { label: "Potentially impacted", className: "bg-health-degraded" },
  { label: "Unaffected", className: "border border-muted-foreground" },
];

export const ImpactCard = ({ incident, disabled }: ImpactCardProps) => {
  const topology = useTopology();
  // The room asks only for blast radius on demand, not background critical nodes.
  const { analysis, run } = useTopologyAnalysis(topology, false);
  const slot = analysis.slots.blast_radius;
  const view = incidentImpactView(incident, topology, slot);
  const freshness = view.resultFreshness ? freshnessBadges[view.resultFreshness] : null;
  const canRun = !disabled && !view.blockedReason && !slot.pending && !analysis.rateLimited;
  const stats = [
    { label: "Services down", value: view.down, className: "text-health-down" },
    { label: "Services potentially impacted", value: view.impacted, className: "text-health-degraded" },
    { label: "Healthy services", value: view.healthy, className: "text-health-healthy" },
  ];

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>Impact</CardTitle>
        <CardDescription className="break-all">
          Recorded origin nodes: <strong className="text-foreground">{view.seedLabels.join(", ")}</strong>
        </CardDescription>
        {freshness && <CardAction><Badge variant={freshness.variant}>{freshness.label}</Badge></CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm text-muted-foreground break-words">
            {view.blockedReason ?? (slot.pending ? "Running blast radius…" : slot.error ? `Analysis failed (${slot.error}).`
              : view.blastRadius ? "Current blast radius for this incident."
              : slot.result ? "Findings are unavailable or stale. Run the analysis again."
              : "No analysis yet. Run blast radius to assess potential impact.")}
          </p>
          <Button type="button" variant="outline" disabled={!canRun} onClick={() => void run("blast_radius", incident.seedNodeIds)}>
            {slot.pending ? "Running…" : "Run blast radius"}
          </Button>
        </div>
        {analysis.rateLimited && <p role="status" className="text-sm text-yellow-500">Analysis rate limit reached. Requests are paused for one minute.</p>}
        {slot.result && <p className="text-xs text-muted-foreground break-all">
          Analyzed: {new Date(slot.result.analyzedAt).toLocaleString()} · Revision: {slot.result.topologyRevision}
        </p>}
        {view.graph && view.graph.nodes.length > 0 && (
          <div className="overflow-hidden rounded-lg border">
            <TopologyCanvas key={view.blastRadius ? "blast-radius" : "health"} topology={view.graph} blastRadius={view.blastRadius} height={320} />
          </div>
        )}
        {view.blastRadius && <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {legend.map((item) => (
            <span key={item.label} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("size-2.5 rounded-xs", item.className)} />
              {item.label}
            </span>
          ))}
        </div>}
        <div className="grid grid-cols-3 gap-2.5">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-lg border px-3 py-2.5">
              <div className="text-xs text-muted-foreground">{stat.label}</div>
              <div className={cn("text-2xl font-semibold", stat.className)}>{stat.value ?? "—"}</div>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Service health counts describe the current environment. Blast radius is potential impact, excluding the origin nodes from the impacted count; it is not confirmed damage or a historical snapshot.</p>
      </CardContent>
    </Card>
  );
};
