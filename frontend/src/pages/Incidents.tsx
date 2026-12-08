import { MainCard } from "@/components/cards/MainCard";
import { SectionBanner } from "@/components/SectionBanner";
import { IncidentsList } from "@/features/incidents/components/IncidentsList";
import { IncidentRoom } from "@/features/incidents/IncidentRoom";
import { mockIncidents } from "@/features/incidents/mockIncidents";
import { mockIncidentDetails } from "@/features/incidents/mockIncidentDetails";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/button";

export default function Incidents() {
  const { incidentId } = useParams();
  const isDetailRoute = incidentId !== undefined;

  const selectedIncident =
    mockIncidentDetails.find((i) => i.id === incidentId) ?? null;

  return (
    <section className="flex flex-col gap-4 w-full p-4">
      <div className="flex justify-between">
        <SectionBanner
          title={selectedIncident ? selectedIncident.title : "Incidents"}
        />
        {isDetailRoute && (
          <Button asChild>
            <Link to="/incidents">Back to list</Link>
          </Button>
        )}
      </div>
      {selectedIncident ? (
        <IncidentRoom incident={selectedIncident} />
      ) : isDetailRoute ? (
        <MainCard title="Incident not found">
          <p role="status" className="text-sm text-muted-foreground">
            This incident is not available.
          </p>
        </MainCard>
      ) : (
        <IncidentsList incidents={mockIncidents} />
      )}
    </section>
  );
}
