import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  Background,
  Controls,
  Panel,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { Button } from "@/components/ui/button";
import { ServiceNode } from "./ServiceNode";
import { topologyToFlowElements } from "./topologyToFlowElements";
import type { BlastRadiusResult, TopologySnapshot } from "./types";

const nodeTypes = {
  service: ServiceNode,
};

const touchQuery = window.matchMedia("(pointer: coarse)");

function subscribeTouch(onChange: () => void) {
  touchQuery.addEventListener("change", onChange);
  return () => touchQuery.removeEventListener("change", onChange);
}

function getIsTouch() {
  return touchQuery.matches;
}

type TopologyCanvasProps = {
  topology: TopologySnapshot;
  blastRadius?: BlastRadiusResult;
  height?: number;
  selectedId?: string;
  onNodeClick?: (nodeId: string) => void;
  onPaneClick?: () => void;
};

export function TopologyCanvas({
  topology,
  blastRadius,
  height = 420,
  selectedId,
  onNodeClick,
  onPaneClick,
}: TopologyCanvasProps) {
  const isTouch = useSyncExternalStore(subscribeTouch, getIsTouch);
  const [unlocked, setUnlocked] = useState(false);
  const locked = isTouch && !unlocked;
  const initial = useMemo(
    () => topologyToFlowElements(topology, blastRadius),
    [topology, blastRadius],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);

  useEffect(() => {
    setNodes(initial.nodes);
    setEdges(initial.edges);
  }, [initial, setNodes, setEdges]);

  useEffect(() => {
    setNodes((current) =>
      current.map((node) => ({ ...node, selected: node.id === selectedId })),
    );
  }, [initial, selectedId, setNodes]);

  return (
    <div
      className={locked ? "topology-locked" : undefined}
      style={{ width: "100%", height }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        colorMode="dark"
        fitView
        fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
        nodesConnectable={false}
        zoomOnScroll={false}
        preventScrolling={false}
        panOnDrag={!locked}
        zoomOnPinch={!locked}
        zoomOnDoubleClick={!locked}
        nodesDraggable={false}
        onNodeClick={(_event, node) => onNodeClick?.(node.id)}
        onPaneClick={() => onPaneClick?.()}
        deleteKeyCode={null}
      >
        <Background gap={20} size={1} color="var(--border)" />
        <Controls showInteractive={false} />
        {isTouch && (
          <Panel position="top-right">
            <Button
              size="sm"
              variant={unlocked ? "default" : "outline"}
              onClick={() => setUnlocked((value) => !value)}
            >
              {unlocked ? "Done" : "Move graph"}
            </Button>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}
