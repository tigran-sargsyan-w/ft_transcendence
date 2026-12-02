import { SectionBanner } from "@/components/SectionBanner";
import { IncidentsList } from "@/features/incidents/components/IncidentsList";
import { IncidentRoom } from "@/features/incidents/IncidentRoom";
import { mockIncidents } from "@/features/incidents/mockIncidents";
import { mockIncidentDetails } from "@/features/incidents/mockIncidentDetails";
import { useNavigate, useParams } from "react-router";

export default function Incidents() {
  const { incidentId } = useParams();
  const navigate = useNavigate();

  const selectedIncident =
    mockIncidentDetails.find((i) => i.id === incidentId) ?? null;

  return (
    <section className="flex flex-col gap-4 w-screen p-4">
      <SectionBanner
        title={selectedIncident ? selectedIncident.title : "Incidents"}
      />
      {selectedIncident ? (
        <IncidentRoom
          incident={selectedIncident}
          onBack={() => navigate("/incidents")}
        />
      ) : (
        <IncidentsList
          incidents={mockIncidents}
          onIncidentClick={(incident) => navigate(`/incidents/${incident.id}`)}
        />
      )}
    </section>
  );
}
