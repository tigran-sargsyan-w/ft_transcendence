import { useMemo } from "react";
import type { Incident } from "./type";
import { StatCard } from "@/components/cards/StatCard";
import { IncidentTimeline } from "./components/IncidentTimeline";
import { IncidentParticipants } from "./components/IncidentParticipants";
import { getStepTime, getTimelineEvents } from "./utils";
import { ImpactCard } from "./components/ImpactCard";
import { mockBlastRadiusFor } from "./mockBlastRadius";
import { mockTopology } from "../topology/mockTopology";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { toneClasses } from "@/components/cards/statTones";

interface IncidentRoomProps {
  incident: Incident;
  onBack: () => void;
}

export const IncidentRoom = ({ incident, onBack }: IncidentRoomProps) => {
  const openTime = getStepTime(incident, "open");
  const investigatingTime = getStepTime(incident, "investigating");
  const resolvedTime = getStepTime(incident, "resolved");

  const timeSteps = [
    {
      title: "1 - Open",
      value: openTime ? openTime : "---",
      tone: incident.status === "open" ? "danger" : "default",
    },
    {
      title: "2 - Investigating",
      value: investigatingTime ? investigatingTime : "---",
      tone: incident.status === "investigating" ? "warning" : "default",
    },
    {
      title: "3 - Resolved",
      value: resolvedTime ? resolvedTime : "---",
      tone: incident.status === "resolved" ? "success" : "default",
    },
  ] as const;

  const timelineEvents = getTimelineEvents(incident.id);
  const blastRadius = useMemo(
    () => mockBlastRadiusFor(incident.seedNodeIds),
    [incident.seedNodeIds],
  );
  const nextStep = incident.status === "open" ? "investigating" : "resolved";

  const changeStatus = () => {};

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
        <div className="flex items-center gap-2">
          <Button variant="outline" className="cursor-pointer">
            Change severity
          </Button>
          {incident.status != "resolved" && (
            <Button className="cursor-pointer" onClick={() => changeStatus()}>
              Mark as {nextStep}
            </Button>
          )}
        </div>
      </div>
      <Card className="py-3 md:hidden">
        <CardContent className="grid grid-cols-3 divide-x divide-border text-center px-0">
          {timeSteps.map((stat) => (
            <div key={stat.title} className="flex flex-col gap-0.5 px-1">
              <span
                className={cn(
                  "flex min-h-7 items-center justify-center font-bold",
                  typeof stat.value === "string"
                    ? "text-xs leading-tight"
                    : "text-lg",
                  toneClasses[stat.tone],
                )}
              >
                {stat.value ?? "—"}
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
      <div className="flex w-full gap-4">
        <ImpactCard topology={mockTopology} analysis={blastRadius} />
      </div>
      <div className="flex flex-col md:flex-row w-full gap-4">
        <IncidentTimeline timelineEvents={timelineEvents} />
        <IncidentParticipants
          participants={incident.participants}
          commander={incident.commander}
        />
      </div>
    </section>
  );
};
