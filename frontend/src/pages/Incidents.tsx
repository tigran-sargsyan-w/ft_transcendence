import { MainCard } from "@/components/cards/MainCard";
import { SectionBanner } from "@/components/SectionBanner";
import { IncidentsList } from "@/features/incidents/components/IncidentsList";
import { IncidentRoom } from "@/features/incidents/components/IncidentRoom";
import { isIncidentId } from "@/features/incidents/protocol";
import { useIncidentList } from "@/features/incidents/useIncidentList";
import { useIncidentRoom } from "@/features/incidents/useIncidentRoom";
import { CreateIncidentForm } from "@/features/incidents/components/CreateIncidentForm";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button";

function IncidentNotFound() {
  return (
    <MainCard title="Incident not found">
      <p role="status" className="text-sm text-muted-foreground">
        This incident is not available.
      </p>
    </MainCard>
  );
}

function IncidentListPage() {
  const { phase, incidents, error, refresh } = useIncidentList();
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const busy = phase === "loading" || phase === "refreshing";

  return (
    <>
      <div className="flex flex-wrap justify-between gap-2">
        <SectionBanner title="Incidents" />
        <div className="flex gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void refresh()}>Refresh</Button>
          {!creating && <Button onClick={() => setCreating(true)}>New incident</Button>}
        </div>
      </div>
      {creating && <CreateIncidentForm
        onCreated={(id) => navigate(`/incidents/${id}`)}
        onCancel={() => { setCreating(false); void refresh(); }}
      />}
      {busy && <p role="status" className="text-sm text-muted-foreground">{incidents === null ? "Loading incidents…" : "Refreshing incidents…"}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}{incidents !== null && " Showing last known incidents."}</p>}
      {incidents !== null && <IncidentsList incidents={incidents} />}
    </>
  );
}

function IncidentDetailPage({ incidentId }: { incidentId: string }) {
  const { incident, timeline, phase, error, refresh, save, postNote } = useIncidentRoom(incidentId);
  const busy = phase === "loading" || phase === "refreshing" || phase === "joining";
  const offline = phase === "disconnected" || phase === "unavailable";

  return (
    <>
      <div className="flex flex-wrap justify-between gap-2">
        <SectionBanner title={incident?.title ?? "Incidents"} />
        <div className="flex gap-2">
          <Button variant="outline" disabled={busy || offline} onClick={() => void refresh()}>Refresh</Button>
          <Button asChild><Link to="/incidents">Back to list</Link></Button>
        </div>
      </div>
      {busy && <p role="status" className="text-sm text-muted-foreground">{phase === "joining" ? "Joining incident room…" : incident ? "Synchronizing incident…" : "Loading incident…"}</p>}
      {offline && <p role="status" className="text-sm text-muted-foreground">{phase === "unavailable" ? "Live connection unavailable. Reload the page to retry." : "Waiting for live connection."}{incident && " Showing last known incident."} Editing is disabled until synchronization completes.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}{incident && " Showing last known incident."}</p>}
      {phase === "not-found" && <IncidentNotFound />}
      {phase === "ready" && <p role="status" className="text-xs text-muted-foreground">Live incident room — synchronized with the backend.</p>}
      {incident && <IncidentRoom incident={incident} timelineEvents={timeline} disabled={phase !== "ready"} onSave={save} onAddNote={postNote} />}
    </>
  );
}

export default function Incidents() {
  const { incidentId } = useParams();

  return (
    <section className="flex flex-col gap-4 w-full p-4">
      {incidentId === undefined ? <IncidentListPage /> : isIncidentId(incidentId) ? (
        <IncidentDetailPage key={incidentId.toLowerCase()} incidentId={incidentId.toLowerCase()} />
      ) : (
        <>
          <div className="flex justify-between">
            <SectionBanner title="Incidents" />
            <Button asChild><Link to="/incidents">Back to list</Link></Button>
          </div>
          <IncidentNotFound />
        </>
      )}
    </section>
  );
}
