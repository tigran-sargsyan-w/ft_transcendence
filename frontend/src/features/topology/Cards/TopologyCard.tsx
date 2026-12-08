import { MainCard } from "@/components/cards/MainCard";
import { TopologyCanvas } from "../TopologyCanvas";
import type { TopologyGraph } from "../types";
import { GraphViewToggle } from "../GraphViewToggle";
import type { GraphMode } from "../graph-presentation";

interface TopologyCardProps {
  topology: (TopologyGraph & { environmentId: string }) | null;
  emptyMessage?: string;
  mode: GraphMode;
  onModeChange: (mode: GraphMode) => void;
  selectedId?: string;
  onNodeClick: (nodeId: string) => void;
  onPaneClick: () => void;
}

export const TopologyCard = ({
  topology,
  emptyMessage = "Topology data unavailable.",
  mode,
  onModeChange,
  selectedId,
  onNodeClick,
  onPaneClick,
}: TopologyCardProps) => {
  return (
    <MainCard title={topology?.environmentId ?? "Topology"} className="min-w-0 flex-3/5">
      <div className="mb-3"><GraphViewToggle mode={mode} onChange={onModeChange} /></div>
      {!topology || topology.nodes.length === 0 ? (
        <p className="text-muted-foreground">{emptyMessage}</p>
      ) : (
        <TopologyCanvas
          key={mode}
          topology={topology}
          selectedId={selectedId}
          onNodeClick={onNodeClick}
          onPaneClick={onPaneClick}
        />
      )}
    </MainCard>
  );
};
