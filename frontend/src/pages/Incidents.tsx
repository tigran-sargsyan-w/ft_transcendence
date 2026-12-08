import { SectionBanner } from "@/components/SectionBanner";
import { IncidentsList } from "@/features/incidents/components/IncidentsList";
import { IncidentRoom } from "@/features/incidents/IncidentRoom";
import { mockIncidents } from "@/features/incidents/mockIncidents";
import { mockIncidentDetails } from "@/features/incidents/mockIncidentDetails";
import { useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button";

export default function Incidents() {
  const { incidentId } = useParams();
  const navigate = useNavigate();

  const selectedIncident =
    mockIncidentDetails.find((i) => i.id === incidentId) ?? null;

  return (
    <section className="flex flex-col gap-4 w-full p-4">
      <div className="flex justify-between">
        <SectionBanner
          title={selectedIncident ? selectedIncident.title : "Incidents"}
        />
        {selectedIncident && (
          <Button
            className="cursor-pointer"
            onClick={() => navigate("/incidents")}
          >
            Back to list
          </Button>
        )}
      </div>
      {selectedIncident ? (
        <IncidentRoom incident={selectedIncident} />
      ) : (
        <IncidentsList
          incidents={mockIncidents}
          onIncidentClick={(incident) => navigate(`/incidents/${incident.id}`)}
        />
      )}
    </section>
  );
}
