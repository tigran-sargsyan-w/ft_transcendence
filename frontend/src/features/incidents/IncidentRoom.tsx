import { useMemo } from "react";
import { formateDate } from "@/lib/date";
import type { Incident } from "./type";
import { StatCard } from "@/components/cards/StatCard";
import { IncidentTimeline } from "./components/IncidentTimeline";
import { IncidentParticipants } from "./components/IncidentParticipants";
import { Runbook } from "./components/Runbook";
import { IncidentChat } from "./components/IncidentChat";
import { getStepTime, getTimelineEvents } from "./utils";
import { ImpactCard } from "./components/ImpactCard";
import { mockBlastRadiusFor } from "./mockBlastRadius";
import { mockTopology } from "../topology/mockTopology";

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

  return (
    <section className="flex flex-col gap-4 w-full">
      <div className="flex gap-4">
        {timeSteps.map((step) => (
          <StatCard
            title={step.title}
            value={step.value}
            tone={step.tone}
            key={step.title}
          />
        ))}
      </div>
      <div className="flex gap-4 flex-1">
        <div className="flex flex-col flex-3/5 gap-4">
          <ImpactCard topology={mockTopology} analysis={blastRadius} />
          <IncidentTimeline timelineEvents={timelineEvents} />
        </div>
        <div className="flex flex-col flex-2/5 gap-4">
          <IncidentParticipants
            participants={incident.participants}
            commander={incident.commander}
          />
          <Runbook />
          <IncidentChat />
        </div>
      </div>
    </section>
  );
};
