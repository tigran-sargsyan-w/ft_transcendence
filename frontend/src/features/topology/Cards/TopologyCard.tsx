import { MainCard } from "@/components/cards/MainCard";
import { TopologyCanvas } from "../TopologyCanvas";
import type { TopologyGraph } from "../types";

interface TopologyCardProps {
  topology: (TopologyGraph & { environmentId: string }) | null;
  emptyMessage?: string;
  selectedId?: string;
  onNodeClick: (nodeId: string) => void;
  onPaneClick: () => void;
}

export const TopologyCard = ({
  topology,
  emptyMessage = "Topology data unavailable.",
  selectedId,
  onNodeClick,
  onPaneClick,
}: TopologyCardProps) => {
  return (
    <MainCard title={topology?.environmentId ?? "Topology"} className="flex-3/5">
      {!topology || topology.nodes.length === 0 ? (
        <p className="text-muted-foreground">{emptyMessage}</p>
      ) : (
        <TopologyCanvas
          topology={topology}
          selectedId={selectedId}
          onNodeClick={onNodeClick}
          onPaneClick={onPaneClick}
        />
      )}
    </MainCard>
  );
};
