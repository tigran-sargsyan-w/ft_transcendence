import { MainCard } from "@/components/cards/MainCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import type { GraphNode, TopologyGraph } from "../types";
import { getServiceDetails } from "../utils";
import { getCriticalityLevel, criticalityStyles } from "../criticality";
import { nodeConnections, nodeKindLabels } from "../graph-presentation";

interface SelectedNodeCardProps {
  node: GraphNode | undefined;
  topology: TopologyGraph | null;
  environmentId?: string;
  criticality?: number;
  onRunBlastRadius?: () => void;
  showTopologyActions?: boolean;
  incidentRole?: string;
  className?: string;
}

function Connections({ title, connections }: {
  title: string;
  connections: ReturnType<typeof nodeConnections>["outgoing"];
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="font-semibold">{title}</span>
      {connections.length === 0 ? <span className="text-muted-foreground">None</span> : (
        <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
          {connections.map(({ id, kind, node }) => <li key={id} className="min-w-0 rounded-md border px-2 py-1 text-sm">
            <span className="block break-all" title={node.id}>{node.label}</span>
            <span className="text-xs text-muted-foreground">{kind.replaceAll("_", " ")} · {nodeKindLabels[node.kind]}</span>
          </li>)}
        </ul>
      )}
    </div>
  );
}

export function SelectedNodeCard({ node, topology, environmentId, criticality, onRunBlastRadius,
  showTopologyActions = false, incidentRole, className = "" }: SelectedNodeCardProps) {
  if (!node || !topology) {
    return <MainCard title="Selected node" className={`min-w-0 ${className}`}>
      <p className="text-sm text-muted-foreground">Select a node in the graph to view its details.</p>
    </MainCard>;
  }
  const details = getServiceDetails(node);
  const connections = nodeConnections(topology, node.id);
  const style = criticality === undefined ? undefined : criticalityStyles[getCriticalityLevel(criticality)];
  return (
    <MainCard title="Selected node" className={`min-w-0 ${className}`}>
      <div className="flex min-w-0 flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <span className="min-w-0 break-all text-lg font-bold">{node.label}</span>
          <Badge variant={node.status} className="uppercase">{node.status}</Badge>
        </div>
        <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2">
          <dt className="text-muted-foreground">Kind</dt><dd>{nodeKindLabels[node.kind]}</dd>
          <dt className="text-muted-foreground">Node ID</dt><dd className="break-all">{node.id}</dd>
          <dt className="text-muted-foreground">Environment</dt><dd className="break-all">{environmentId ?? "Unavailable"}</dd>
          {node.kind === "service" && <>
            <dt className="text-muted-foreground">Compose project</dt><dd className="break-all">{details.composeProject ?? "Unavailable"}</dd>
            <dt className="text-muted-foreground">Image</dt><dd className="break-all">{details.image ?? "Unavailable"}</dd>
          </>}
          {incidentRole !== undefined && <>
            <dt className="text-muted-foreground">Incident role</dt><dd>{incidentRole}</dd>
          </>}
        </dl>
        {showTopologyActions && <div className="flex flex-col gap-1">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Criticality</span>
            <span>{criticality?.toFixed(2) ?? "Unavailable"}</span>
          </div>
          {criticality !== undefined && <Progress value={criticality * 100} className={style?.bar} />}
        </div>}
        <Connections title="Outgoing connections" connections={connections.outgoing} />
        <Connections title="Incoming connections" connections={connections.incoming} />
        {showTopologyActions && <div className="flex flex-wrap items-start gap-2">
          {node.kind === "service" && <div className="flex flex-col items-center gap-1">
            <Button variant="outline" disabled aria-describedby="log-viewing-note">View logs</Button>
            <span id="log-viewing-note" className="text-xs text-muted-foreground">Coming soon</span>
          </div>}
          <Button disabled={!onRunBlastRadius} onClick={onRunBlastRadius}>Run blast radius</Button>
        </div>}
      </div>
    </MainCard>
  );
}
