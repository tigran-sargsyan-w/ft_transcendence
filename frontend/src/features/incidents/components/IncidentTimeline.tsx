import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { TimelineKind, TimelineEntry } from "../type";
import { TimelineItem } from "./TimelineItem";
import { timelineKindLabels } from "../utils";
import { Badge } from "@/components/ui/badge";
import { useState } from "react";

interface IncidentTimelineProps {
  timelineEvents: TimelineEntry[];
}

export const IncidentTimeline = ({ timelineEvents }: IncidentTimelineProps) => {
  const [filter, setFilter] = useState<string | null>(null);

  const filterEvents = filter
    ? timelineEvents.filter((event) => event.kind === filter)
    : timelineEvents;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Timeline</CardTitle>
        <CardAction className="flex gap-2">
          <Badge
            variant={filter === null ? "default" : "outline"}
            className="cursor-pointer"
            onClick={() => setFilter(null)}
          >
            All
          </Badge>
          {Object.entries(timelineKindLabels).map(([kind, label]) => (
            <Badge
              key={kind}
              variant={filter === kind ? "default" : "outline"}
              className="cursor-pointer"
              onClick={() => setFilter(kind)}
            >
              {label}
            </Badge>
          ))}
        </CardAction>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col pl-1">
          {filterEvents.map((event) => (
            <TimelineItem key={event.id} event={event} />
          ))}
        </ol>
      </CardContent>
    </Card>
  );
};
