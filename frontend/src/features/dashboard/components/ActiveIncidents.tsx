import { MainCard } from "@/components/cards/MainCard";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatElapsedSince } from "@/lib/date";
import type { IncidentSummary } from "@/features/incidents/types";
import { activeDashboardIncidents } from "../incident-state";
import { Link } from "react-router";

interface ActiveIncidentsProps {
  incidents: IncidentSummary[] | null;
}

export const ActiveIncidents = ({ incidents }: ActiveIncidentsProps) => {
  const activeIncidents = activeDashboardIncidents(incidents);

  return (
    <MainCard
      title="Active incidents"
      linkLabel="View all incidents"
      linkTarget="/incidents"
    >
      <p className="mb-2 text-xs text-muted-foreground">Open and investigating incidents</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-px">Severity</TableHead>
            <TableHead className="w-full">Incident</TableHead>
            <TableHead className="w-px">Status</TableHead>
            <TableHead className="hidden md:table-cell">Duration</TableHead>
            <TableHead className="hidden md:table-cell">Commander</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {activeIncidents.length === 0 && (
            <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">
              {incidents === null ? "No incident snapshot available." : "No active incidents."}
            </TableCell></TableRow>
          )}
          {activeIncidents.map((i) => (
            <TableRow key={i.id}>
              <TableCell>
                <Badge variant={i.severity}>{i.severity.toUpperCase()}</Badge>
              </TableCell>
              <TableCell className="max-w-0 w-full truncate">
                <Link to={`/incidents/${i.id}`} className="hover:underline focus-visible:underline">{i.title}</Link>
              </TableCell>
              <TableCell>
                <Badge variant={i.status} className="uppercase">
                  {i.status}
                </Badge>
              </TableCell>
              <TableCell className="hidden md:table-cell">
                {formatElapsedSince(i.startedAt, i.resolvedAt)}
              </TableCell>
              <TableCell className="hidden md:table-cell">
                {i.commander.displayName}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </MainCard>
  );
};
