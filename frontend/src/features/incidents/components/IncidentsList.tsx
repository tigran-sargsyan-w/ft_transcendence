import type { IncidentSummary } from "../type";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { formateDate, formatElapsedSince } from "@/lib/date";
import { useTopology } from "@/features/topology/TopologyContext";
import { isTopologyCurrent } from "@/features/topology/subscription";
import { Link } from "react-router";

interface IncidentsListProps {
  incidents: IncidentSummary[];
}

const FILTERS = ["Active", "Resolved", "All"] as const;

type Filter = (typeof FILTERS)[number];

export const IncidentsList = ({ incidents }: IncidentsListProps) => {
  const [selectedFilter, setSelectedFilter] = useState<Filter>("All");
  const topology = useTopology();
  const currentGraph = isTopologyCurrent(topology) ? topology.graph : null;

  const visibleIncidents = incidents.filter((incident) => {
    if (selectedFilter === "All") return true;
    if (selectedFilter === "Resolved") return incident.status === "resolved";
    return incident.status !== "resolved"; // "Active"
  });

  return (
    <Card>
      <CardHeader className="flex justify-between">
        <div className="flex gap-2 p-1  rounded-md ">
          {FILTERS.map((filter) => (
            <Button
              key={filter}
              variant={filter === selectedFilter ? "default" : "outline"}
              aria-pressed={filter === selectedFilter}
              onClick={() => setSelectedFilter(filter)}
              className="cursor-pointer"
            >
              {filter}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {!currentGraph && <p role="status" className="mb-2 text-xs text-muted-foreground">Live topology unavailable or stale. Showing recorded origin node IDs.</p>}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Severity</TableHead>
              <TableHead>Incident</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Started</TableHead>
              <TableHead>Duration</TableHead>
              <TableHead>Commander</TableHead>
              <TableHead>Origin nodes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleIncidents.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">
                {incidents.length === 0 ? "No incidents yet." : "No incidents match this filter."}
              </TableCell></TableRow>
            )}
            {visibleIncidents.map((incident) => (
              <TableRow key={incident.id} className="relative cursor-pointer">
                <TableCell>
                  <Badge variant={incident.severity} className="uppercase">
                    {incident.severity}
                  </Badge>
                </TableCell>
                <TableCell>
                  {/* Stretched link: its ::after covers the whole row */}
                  <Link
                    to={`/incidents/${incident.id}`}
                    className="after:absolute after:inset-0"
                  >
                    {incident.title}
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge variant={incident.status} className="uppercase">
                    {incident.status}
                  </Badge>
                </TableCell>
                <TableCell>{formateDate(incident.startedAt)}</TableCell>
                <TableCell>
                  {formatElapsedSince(incident.startedAt, incident.resolvedAt)}
                </TableCell>
                <TableCell>{incident.commander.displayName}</TableCell>
                <TableCell>
                  {incident.seedNodeIds.map(
                    (id) => (
                      <Badge
                        key={id}
                        variant="outline"
                        className="max-w-full break-all whitespace-normal"
                      >
                        {(currentGraph?.environmentId === incident.environmentId
                          ? currentGraph.nodes.find((node) => node.id === id)?.label : undefined) ?? id}
                      </Badge>
                    ),
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
};
