import { useEffect, useMemo, useState } from "react";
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
import { TopologyCanvas } from "@/features/topology/components/TopologyCanvas";
import { GraphViewToggle } from "@/features/topology/components/GraphViewToggle";
import { SelectedNodeCard } from "@/features/topology/components/SelectedNodeCard";
import { defaultIncidentGraphMode, findVisibleNode, graphForMode, hiddenGraphNodes, incidentNodeRole, type GraphMode } from "@/features/topology/graph-presentation";
import { useTopology } from "@/features/topology/TopologyContext";
import { useTopologyAnalysis } from "@/features/topology/useTopologyAnalysis";
import type { AnalysisFreshness } from "@/features/topology/types";
import type { IncidentSummary } from "../types";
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
  const [modeOverride, setMode] = useState<GraphMode | null>(null);
  const mode = modeOverride ?? defaultIncidentGraphMode(view.graph, incident.seedNodeIds);
  const visibleGraph = useMemo(() => graphForMode(view.graph, mode), [view.graph, mode]);
  const [selectedId, setSelectedId] = useState<string>();
  const selectedNode = findVisibleNode(visibleGraph, selectedId);
  useEffect(() => {
    if (visibleGraph && selectedId !== undefined && !selectedNode) setSelectedId(undefined);
  }, [visibleGraph, selectedId, selectedNode]);
  const hiddenOrigins = hiddenGraphNodes(view.graph, visibleGraph, incident.seedNodeIds);
  const hiddenImpacted = hiddenGraphNodes(view.graph, visibleGraph,
    view.blastRadius?.affectedNodeIds.filter((id) => !incident.seedNodeIds.includes(id)) ?? []);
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
        <GraphViewToggle mode={mode} onChange={setMode} />
        {(hiddenOrigins > 0 || hiddenImpacted > 0) && <p role="status" className="text-xs text-muted-foreground">
          Services view hides {hiddenOrigins} origin and {hiddenImpacted} potentially impacted infrastructure nodes. Switch to Full infrastructure to inspect them.
        </p>}
        {visibleGraph && (visibleGraph.nodes.length === 0 ? <p className="text-sm text-muted-foreground">No nodes in this view.</p> : (
          <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="min-w-0 overflow-hidden rounded-lg border">
              <TopologyCanvas key={`${mode}:${view.blastRadius ? "blast-radius" : "health"}`} topology={visibleGraph}
                blastRadius={view.blastRadius} height={420} selectedId={selectedNode?.id}
                onNodeClick={setSelectedId} onPaneClick={() => setSelectedId(undefined)} />
            </div>
            <SelectedNodeCard node={selectedNode} topology={view.graph} environmentId={view.graph?.environmentId}
              incidentRole={selectedNode ? incidentNodeRole(selectedNode.id, incident.seedNodeIds, view.blastRadius) : undefined} />
          </div>
        ))}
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
