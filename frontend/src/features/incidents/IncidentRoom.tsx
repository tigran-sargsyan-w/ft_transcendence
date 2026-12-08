import { useState } from "react";
import type { IncidentChanges } from "./api";
import type { IncidentNoteResult, IncidentSaveResult } from "./room-state";
import { EditIncidentForm } from "./components/EditIncidentForm";
import { Button } from "@/components/ui/button";
import type { Incident, TimelineEntry } from "./type";
import { StatCard } from "@/components/cards/StatCard";
import { IncidentTimeline } from "./components/IncidentTimeline";
import { getStepTime } from "./utils";
import { MainCard } from "@/components/cards/MainCard";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { toneClasses } from "@/components/cards/statTones";

interface IncidentRoomProps {
  incident: Incident;
  timelineEvents: TimelineEntry[];
  disabled: boolean;
  onSave: (changes: IncidentChanges) => Promise<IncidentSaveResult>;
  onAddNote: (body: string) => Promise<IncidentNoteResult>;
}

export const IncidentRoom = ({ incident, timelineEvents, disabled, onSave, onAddNote }: IncidentRoomProps) => {
  const [editing, setEditing] = useState(false);
  const openTime = getStepTime(incident, "open");
  const investigatingTime = getStepTime(incident, "investigating");
  const resolvedTime = getStepTime(incident, "resolved");

  const timeSteps = [
    {
      title: "1 - Open",
      value: openTime ? openTime : "—",
      tone: incident.status === "open" ? "danger" : "default",
    },
    {
      title: "2 - Investigating",
      value: investigatingTime ? investigatingTime : "—",
      tone: incident.status === "investigating" ? "warning" : "default",
    },
    {
      title: "3 - Resolved",
      value: resolvedTime ? resolvedTime : "—",
      tone: incident.status === "resolved" ? "success" : "default",
    },
  ] as const;

  return (
    <section className="flex flex-col gap-4 w-full">
      <div className="flex flex-col md:flex-row gap-2 justify-between items-baseline md:items-center">
        <div className="flex flex-1 gap-2 justify-between md:justify-start items-center">
          <Badge variant={incident.severity} className="uppercase">
            {incident.severity}
          </Badge>
          <Badge variant={incident.status} className="uppercase">
            {incident.status}
          </Badge>
          <span className="text-xs text-muted-foreground">
            Started at {openTime} - Commander : {incident.commander.displayName}
          </span>
        </div>
        {!editing && <Button variant="outline" disabled={disabled} onClick={() => setEditing(true)}>Edit incident</Button>}
      </div>
      {editing && <EditIncidentForm incident={incident} disabled={disabled} onSave={onSave} onCancel={() => setEditing(false)} />}
      <Card className="py-3 md:hidden">
        <CardContent className="grid grid-cols-3 divide-x divide-border text-center px-0">
          {timeSteps.map((stat) => (
            <div key={stat.title} className="flex flex-col gap-0.5 px-1">
              <span
                className={cn(
                  "flex min-h-7 items-center justify-center font-bold",
                  toneClasses[stat.tone],
                )}
              >
                {stat.value}
              </span>
              <span className="text-[10px] uppercase text-muted-foreground">
                {stat.title}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
      <div className="hidden md:flex gap-4">
        {timeSteps.map((step) => (
          <StatCard
            title={step.title}
            value={step.value}
            tone={step.tone}
            key={step.title}
          />
        ))}
      </div>
      <MainCard title="Impact">
        <p role="status" className="text-sm text-muted-foreground">Incident impact analysis is not available yet.</p>
      </MainCard>
      <IncidentTimeline timelineEvents={timelineEvents} disabled={disabled} onAddNote={onAddNote} />
    </section>
  );
};
