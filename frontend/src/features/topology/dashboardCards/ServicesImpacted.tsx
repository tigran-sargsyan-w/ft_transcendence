import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link } from "react-router";
import type { IncidentListState } from "@/features/incidents/list-state";
import { dashboardImpactView, type DashboardImpactRequest } from "@/features/dashboard/impact-state";
import type { TopologySubscriptionState } from "../subscription";
import type { AnalysisSlot } from "../analysis-state";

interface ServicesImpactedProps {
  list: IncidentListState;
  topology: TopologySubscriptionState;
  slot: AnalysisSlot;
  rateLimited: boolean;
  onRun: (seeds: readonly string[]) => void;
}

export const ServicesImpacted = ({ list, topology, slot, rateLimited, onRun }: ServicesImpactedProps) => {
  const [selectedId, setSelectedId] = useState("");
  const [requested, setRequested] = useState<DashboardImpactRequest | null>(null);
  const view = dashboardImpactView(list, selectedId, requested, topology, slot, rateLimited);

  // An incident that is no longer active must not silently become the next
  // selected incident or reuse its previous result if it is later reopened.
  useEffect(() => {
    if (view.ready && selectedId && !view.selected) {
      setSelectedId("");
      setRequested(null);
    }
  }, [view.ready, view.selected, selectedId]);

  function runSelected() {
    if (!view.canRun || !view.selected) return;
    setRequested({ incidentId: view.selected.id, previousSlot: slot });
    onRun(view.selected.seedNodeIds);
  }

  return (
    <Card className="min-w-0 flex-1">
      <CardHeader><CardTitle>Potentially impacted services</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-2">
        <strong className="text-2xl font-bold">{view.impacted ?? "—"}</strong>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          Incident
          <select className="w-full min-w-0 rounded-md border bg-background px-2 py-2" value={view.selected?.id ?? ""}
            disabled={!view.ready} onChange={(event) => { setSelectedId(event.target.value); setRequested(null); }}>
            <option value="">Select an active incident</option>
            {view.options.map((incident) => <option key={incident.id} value={incident.id}>{incident.severity.toUpperCase()} · {incident.title}</option>)}
          </select>
        </label>
        {view.selected && <p className="text-xs text-muted-foreground break-words">Recorded origins: {view.seedLabels.join(", ")}</p>}
        <Button type="button" variant="outline" disabled={!view.canRun} onClick={runSelected}>
          {slot.pending ? "Running…" : "Run blast radius"}
        </Button>
        <p role="status" className="text-xs text-muted-foreground break-words">{view.notice}</p>
        {rateLimited && <p role="status" className="text-xs text-yellow-500">Analysis rate limit reached. Requests are paused for one minute.</p>}
        {view.result && <p className="text-xs text-muted-foreground break-all">
          {view.resultFreshness ?? "Unavailable"} · Revision: {view.result.topologyRevision} · Analyzed: {new Date(view.result.analyzedAt).toLocaleString()}
        </p>}
        <p className="text-xs text-muted-foreground">Potential structural impact, excluding recorded origins; not confirmed damage.</p>
        {view.selected && <Link className="text-xs underline" to={`/incidents/${view.selected.id}`}>Open incident room</Link>}
      </CardContent>
    </Card>
  );
};
