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
import { useRef, useState, type FormEvent } from "react";
import { Textarea } from "@/components/ui/textarea";
import type { IncidentNoteResult } from "../room-state";
import { validateIncidentNote } from "../validation";
import { Button } from "@/components/ui/button";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

interface IncidentTimelineProps {
  timelineEvents: TimelineEntry[];
  disabled: boolean;
  onAddNote: (body: string) => Promise<IncidentNoteResult>;
}

// Object.entries types its keys as string: restore TimelineKind once here.
const kindEntries = (Object.entries(timelineKindLabels) as [TimelineKind, string][])
  .filter(([kind]) => kind !== "infra_event" && kind !== "analysis");

export const IncidentTimeline = ({ timelineEvents, disabled, onAddNote }: IncidentTimelineProps) => {
  const [filter, setFilter] = useState<TimelineKind | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const submitting = useRef(false);
  const validation = validateIncidentNote(note);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || submitting.current || uncertain) return;
    if (!validation.ok) { setError(validation.error); return; }
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await onAddNote(validation.body);
      if (result.kind === "saved") {
        setNote("");
        setFilter((current) => current === null ? null : "note");
      } else if (result.kind === "error" || result.kind === "uncertain") {
        setError(result.message);
        setUncertain(result.kind === "uncertain");
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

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
            aria-label="Timeline filter"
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
        {filterEvents.length === 0 && <p role="status" className="text-sm text-muted-foreground">No timeline entries match this filter.</p>}
        <ol className="flex flex-col pl-1">
          {filterEvents.map((event) => (
            <TimelineItem key={event.id} event={event} />
          ))}
        </ol>
      </CardContent>
      <CardFooter>
        <form className="flex w-full flex-col gap-2" onSubmit={(event) => void submit(event)}>
          <label className="flex flex-col gap-1 text-sm">
            Add a note to the timeline
            <Textarea value={note} maxLength={2000} required disabled={disabled || busy || uncertain}
              onChange={(event) => setNote(event.target.value)} />
          </label>
          <span className="text-xs text-muted-foreground">{note.length}/2000</span>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {uncertain ? (
            <Button type="button" variant="outline" disabled={disabled || busy} onClick={() => {
              setNote(""); setUncertain(false); setError(null);
            }}>Discard draft after checking timeline</Button>
          ) : (
            <Button type="submit" disabled={disabled || busy || !validation.ok}>{busy ? "Adding…" : "Add note"}</Button>
          )}
        </form>
      </CardFooter>
    </Card>
  );
};
