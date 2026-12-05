import { MainCard } from "@/components/cards/MainCard";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableBody,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import type { GraphNode, CriticalNodeRow, TopologyGraph } from "../types";
import {
  getCriticality,
  getIsUsedBy,
  getServiceDetails,
} from "../utils";

interface ServicesListCardProps {
  services: GraphNode[];
  criticalNodes?: CriticalNodeRow[];
  onServiceClick: (service: GraphNode) => void;
  topology: (TopologyGraph & { environmentId: string }) | null;
}

export const ServicesListCard = ({
  services,
  criticalNodes,
  onServiceClick,
  topology,
}: ServicesListCardProps) => {
  const detailedServices = services.map(getServiceDetails);
  const title = topology ? `Services — ${topology.environmentId}` : "Services";
  if (!topology || services.length === 0) {
    return (
      <MainCard title={title}>
        <p className="text-muted-foreground">{topology ? "No services in the displayed topology." : "Service data unavailable."}</p>
      </MainCard>
    );
  }

  return (
    <MainCard title={title}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Service</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Compose project</TableHead>
            <TableHead>Image</TableHead>
            <TableHead>Criticality</TableHead>
            <TableHead>Used by</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {detailedServices.map((s) => (
            <TableRow
              key={s.id}
              onClick={() => onServiceClick(s.node)}
              className="cursor-pointer"
            >
              <TableCell>{s.name}</TableCell>
              <TableCell>
                <Badge variant={s.status} className="uppercase">
                  {s.status}
                </Badge>
              </TableCell>
              <TableCell>{s.composeProject ?? "Unavailable"}</TableCell>
              <TableCell>{s.image ?? "Unavailable"}</TableCell>
              <TableCell>
                {(criticalNodes && getCriticality(criticalNodes, s.id)?.toFixed(2)) ?? "—"}
              </TableCell>
              <TableCell>{getIsUsedBy(topology, s.id).length}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </MainCard>
  );
};
