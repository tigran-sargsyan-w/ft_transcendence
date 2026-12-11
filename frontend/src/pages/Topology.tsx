import { StatCard } from "@/components/cards/StatCard";
import { toneClasses } from "@/components/cards/statTones";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { SectionBanner } from "@/components/SectionBanner";
import { SelectedNodeCard } from "@/features/topology/components/SelectedNodeCard";
import { findVisibleNode, graphForMode, type GraphMode } from "@/features/topology/graph-presentation";
import { ServicesListCard } from "@/features/topology/components/ServicesListCard";
import { TopologyCard } from "@/features/topology/components/TopologyCard";
import { useTopology } from "@/features/topology/TopologyContext";
import { getCriticality } from "@/features/topology/utils";
import { buildServiceView, emptyServiceMessage, topologyNotice } from "@/features/topology/view-state";
import { useEffect, useMemo, useState } from "react";
import { AnalysisCard } from "@/features/topology/components/AnalysisCard";
import { useTopologyAnalysis } from "@/features/topology/useTopologyAnalysis";
import { currentCriticalNodes, currentImpactedServices } from "@/features/topology/analysis-state";

export default function Topology() {
  const state = useTopology();
  const { graph } = state;
  const { topology: serviceGraph, services, counts } = useMemo(() => buildServiceView(graph), [graph]);
  const notice = topologyNotice(state);
  const emptyMessage = emptyServiceMessage(state);
  const [mode, setMode] = useState<GraphMode>("services");
  const visibleGraph = useMemo(() => graphForMode(graph, mode), [graph, mode]);
  const [selectedNodeId, setSelectedNodeId] = useState<string>();
  const selectedNode = findVisibleNode(visibleGraph, selectedNodeId);
  const { analysis, run } = useTopologyAnalysis(state);
  const [seedId, setSeedId] = useState<string>();
  const criticalNodes = currentCriticalNodes(analysis.slots.critical_nodes, state);
  const impacted = currentImpactedServices(analysis.slots.blast_radius, state);
  const activeSeed = seedId === undefined ? selectedNode?.id ?? "" :
    graph?.nodes.some((node) => node.id === seedId) ? seedId : "";
  const canAnalyze = notice.current && !analysis.rateLimited;

  function runSelectedBlastRadius() {
    if (!selectedNode) return;
    setSeedId(selectedNode.id);
    void run("blast_radius", [selectedNode.id]);
  }

  // Keep selection across updates, but clear nodes removed or hidden by the view.
  useEffect(() => {
    if (visibleGraph && selectedNodeId !== undefined && !selectedNode) setSelectedNodeId(undefined);
  }, [visibleGraph, selectedNode, selectedNodeId]);

  useEffect(() => {
    if (notice.current && seedId && !graph?.nodes.some((node) => node.id === seedId)) setSeedId("");
  }, [notice.current, graph, seedId]);

  const lastSnapshot = graph ? new Date(graph.lastSnapshotCapturedAt).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  }) : null;
  const stats = [
    { title: "Services", value: graph ? services.length : null, tone: "default" },
    { title: "Healthy", value: counts?.healthy ?? null, tone: notice.current ? "success" : "default" },
    { title: "Potentially impacted", value: impacted, tone: impacted === null ? "default" : "warning" },
    { title: "Down", value: counts?.down ?? null, tone: notice.current ? "danger" : "default" },
    { title: "Last snapshot", value: lastSnapshot, tone: "default" },
  ] as const;

  function handleNodeClick(nodeId: string) {
    setSelectedNodeId(findVisibleNode(visibleGraph, nodeId)?.id);
  }

  return (
    <section className="flex flex-col gap-4 w-full p-4">
      <SectionBanner title="Topology" />
      <p role="status" className={cn("rounded-md border px-3 py-2 text-sm", notice.current ? "text-muted-foreground" : "border-yellow-600 text-yellow-500")}>
        {notice.message}
        {state.error && <span className="ml-2 break-all">({state.error})</span>}
      </p>
      {impacted !== null && <p className="text-xs text-muted-foreground break-all">Potentially impacted services — blast radius for seed: {analysis.slots.blast_radius.seeds.join(", ")} (excluding seed).</p>}
      <Card className="py-3 md:hidden">
        <CardContent className="grid grid-cols-5 divide-x divide-border text-center">
          {stats.map((stat) => (
            <div key={stat.title} className="flex flex-col gap-0.5 px-1">
              <span
                className={cn(
                  "flex min-h-7 items-center justify-center font-bold",
                  typeof stat.value === "string"
                    ? "text-xs leading-tight"
                    : "text-lg",
                  toneClasses[stat.tone],
                )}
              >
                {stat.value ?? "—"}
              </span>
              <span className="text-[10px] uppercase text-muted-foreground">
                {stat.title}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
      <div className="hidden md:flex gap-4">
        {stats.map((stat) => (
          <StatCard key={stat.title} {...stat} description="" />
        ))}
      </div>
      <div className="flex flex-col md:flex-row gap-4">
        <TopologyCard
          topology={visibleGraph}
          mode={mode}
          onModeChange={setMode}
          emptyMessage={mode === "full" && graph ? "No infrastructure nodes to display." : emptyMessage}
          selectedId={selectedNode?.id}
          onNodeClick={handleNodeClick}
          onPaneClick={() => setSelectedNodeId(undefined)}
        />
        <SelectedNodeCard
          node={selectedNode}
          topology={graph}
          className="flex-2/5"
          showTopologyActions
          criticality={selectedNode && criticalNodes ? getCriticality(criticalNodes, selectedNode.id) : undefined}
          onRunBlastRadius={selectedNode && canAnalyze && !analysis.slots.blast_radius.pending ? runSelectedBlastRadius : undefined}
          environmentId={graph?.environmentId}
        />
      </div>
      <AnalysisCard topology={state} analysis={analysis} seedId={activeSeed} onSeedChange={setSeedId} onRun={run} />
      <ServicesListCard
        services={services}
        topology={serviceGraph}
        emptyMessage={emptyMessage}
        selectedId={selectedNode?.id}
        criticalNodes={criticalNodes}
        onServiceClick={(service) => handleNodeClick(service.id)}
      />
    </section>
  );
}
