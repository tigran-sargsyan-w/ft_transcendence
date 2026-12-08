import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { TimelineEntry, TimelineKind } from "../type";
import { TimelineItem } from "./TimelineItem";
import { timelineKindLabels } from "../utils";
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

// Object.entries types its keys as string: restore TimelineKind once here.
const kindEntries = Object.entries(timelineKindLabels) as [
  TimelineKind,
  string,
][];

export const IncidentTimeline = ({ timelineEvents }: IncidentTimelineProps) => {
  const [filter, setFilter] = useState<TimelineKind | null>(null);
  const [note, setNote] = useState<string>("");

  const filterEvents = filter
    ? timelineEvents.filter((event) => event.kind === filter)
    : timelineEvents;

  return (
    <Card className="flex-1">
      <CardHeader>
        <CardTitle>Timeline</CardTitle>
        <CardAction className="hidden gap-2 md:flex">
          <Button
            size="xs"
            variant={filter === null ? "default" : "outline"}
            aria-pressed={filter === null}
            className="cursor-pointer"
            onClick={() => setFilter(null)}
          >
            All
          </Button>
          {kindEntries.map(([kind, label]) => (
            <Button
              key={kind}
              size="xs"
              variant={filter === kind ? "default" : "outline"}
              aria-pressed={filter === kind}
              className="cursor-pointer"
              onClick={() => setFilter(kind)}
            >
              {label}
            </Button>
          ))}
        </CardAction>
        <CardAction className="flex gap-2 md:hidden">
          <NativeSelect
            value={filter ?? ""}
            onChange={(e) =>
              setFilter((e.target.value as TimelineKind) || null)
            }
          >
            <NativeSelectOption value="">All</NativeSelectOption>
            {kindEntries.map(([kind, label]) => (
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
