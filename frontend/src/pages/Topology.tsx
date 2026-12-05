import { StatCard } from "@/components/cards/StatCard";
import { toneClasses } from "@/components/cards/statTones";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { SectionBanner } from "@/components/SectionBanner";
import { SelectedServiceCard } from "@/features/topology/Cards/SelectedServiceCard";
import { ServicesListCard } from "@/features/topology/Cards/ServicesListCard";
import { TopologyCard } from "@/features/topology/Cards/TopologyCard";
import { useTopology } from "@/features/topology/TopologyContext";
import { getDependances, getIsUsedBy } from "@/features/topology/utils";
import { buildServiceView, findSelectedService, topologyNotice } from "@/features/topology/view-state";
import { useEffect, useMemo, useState } from "react";

export default function Topology() {
  const state = useTopology();
  const { graph } = state;
  const { topology: serviceGraph, services, counts } = useMemo(() => buildServiceView(graph), [graph]);
  const notice = topologyNotice(state);
  const [selectedServiceId, setSelectedServiceId] = useState<string>();
  const selectedService = findSelectedService(services, selectedServiceId);

  // Keep the ID across status updates/reconnects, but clear a removed service.
  useEffect(() => {
    if (graph && selectedServiceId !== undefined && !selectedService) setSelectedServiceId(undefined);
  }, [graph, selectedService, selectedServiceId]);

  const lastSnapshot = graph ? new Date(graph.lastSnapshotCapturedAt).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  }) : null;
  const stats = [
    { title: "Services", value: graph ? services.length : null, tone: "default" },
    { title: "Healthy", value: counts?.healthy ?? null, tone: notice.current ? "success" : "default" },
    { title: "Impacted", value: null, tone: "default" },
    { title: "Down", value: counts?.down ?? null, tone: notice.current ? "danger" : "default" },
    { title: "Last snapshot", value: lastSnapshot, tone: "default" },
  ] as const;

  function handleNodeClick(nodeId: string) {
    setSelectedServiceId(findSelectedService(services, nodeId)?.id);
  }

  return (
    <section className="flex flex-col gap-4 w-full p-4">
      <SectionBanner title="Topology" />
      <p role="status" className={cn("rounded-md border px-3 py-2 text-sm", notice.current ? "text-muted-foreground" : "border-yellow-600 text-yellow-500")}>
        {notice.message}
        {state.error && <span className="ml-2 break-all">({state.error})</span>}
      </p>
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
          topology={serviceGraph}
          selectedId={selectedService?.id}
          onNodeClick={handleNodeClick}
          onPaneClick={() => setSelectedServiceId(undefined)}
        />
        <SelectedServiceCard
          service={selectedService}
          criticality={undefined}
          environmentId={graph?.environmentId}
          dependances={selectedService && serviceGraph ? getDependances(serviceGraph, selectedService.id) : undefined}
          usedBy={selectedService && serviceGraph ? getIsUsedBy(serviceGraph, selectedService.id) : undefined}
        />
      </div>
      <ServicesListCard
        services={services}
        topology={serviceGraph}
        onServiceClick={(service) => handleNodeClick(service.id)}
      />
    </section>
  );
}
