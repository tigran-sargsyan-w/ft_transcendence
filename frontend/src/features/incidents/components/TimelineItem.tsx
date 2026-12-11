import { extractTime } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { TimelineEntry } from "../types";
import { timelineKindLabels } from "../utils";
import { timelineStyles } from "../presentation";

interface TimelineItemProps {
  event: TimelineEntry;
}

export const TimelineItem = ({ event }: TimelineItemProps) => {
  return (
    <li className="flex gap-3.5">
      <div className="flex w-3.5 shrink-0 flex-col items-center">
        <span
          aria-hidden="true"
          className={cn(
            "mt-1 size-3 rounded-full ring-1 ring-offset-[3px] ring-offset-card",
            timelineStyles[event.kind].dot,
          )}
        />
        <span aria-hidden="true" className="w-0.5 flex-1 bg-border" />
      </div>
      <div className="min-w-0 pb-4">
        <div className="flex flex-wrap items-baseline gap-2 text-xs text-muted-foreground">
          <time dateTime={event.occurredAt} className="font-mono">
            {extractTime(event.occurredAt)}
          </time>
          <span className={cn("font-semibold", timelineStyles[event.kind].text)}>
            {timelineKindLabels[event.kind]}
          </span>
          <span>{event.author?.displayName ?? "System"}</span>
        </div>
        <p className="mt-0.5 whitespace-pre-wrap break-words">{event.summary}</p>
      </div>
    </li>
  );
};
