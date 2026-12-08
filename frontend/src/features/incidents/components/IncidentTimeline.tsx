import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { TimelineEntry } from "../type";
import { TimelineItem } from "./TimelineItem";
import { timelineKindLabels } from "../utils";
import { Badge } from "@/components/ui/badge";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { addNote } from "../api";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

interface IncidentTimelineProps {
  timelineEvents: TimelineEntry[];
}

export const IncidentTimeline = ({ timelineEvents }: IncidentTimelineProps) => {
  const [filter, setFilter] = useState<string | null>(null);
  const [note, setNote] = useState<string>("");

  const filterEvents = filter
    ? timelineEvents.filter((event) => event.kind === filter)
    : timelineEvents;

  return (
    <Card className="flex-1">
      <CardHeader>
        <CardTitle>Timeline</CardTitle>
        <CardAction className="hidden gap-2 md:flex">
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
        <CardAction className="flex gap-2 md:hidden">
          <NativeSelect
            value={filter ?? ""}
            onChange={(e) => setFilter(e.target.value || null)}
          >
            <NativeSelectOption value="">All</NativeSelectOption>
            {Object.entries(timelineKindLabels).map(([kind, label]) => (
              <NativeSelectOption key={kind} value={kind}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col pl-1">
          {filterEvents.map((event) => (
            <TimelineItem key={event.id} event={event} />
          ))}
        </ol>
      </CardContent>
      <CardFooter className="flex gap-2">
        <Input
          placeholder="Add a note to the timeline..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={2000}
        />
        <Button onClick={() => addNote}> Add note</Button>
      </CardFooter>
    </Card>
  );
};
