import { useEffect, useRef, useState, type FormEvent } from "react";
import { MainCard } from "@/components/cards/MainCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useTopology } from "@/features/topology/TopologyContext";
import { isTopologyCurrent } from "@/features/topology/subscription";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { ApiError } from "@/services/api";
import { createIncident } from "../api";
import type { IncidentSeverity } from "../types";
import { INCIDENT_SEVERITIES, MAX_INCIDENT_SEEDS, validateIncidentCreation } from "../validation";

interface CreateIncidentFormProps {
  onCreated: (id: string) => void;
  onCancel: () => void;
}

export function CreateIncidentForm({ onCreated, onCancel }: CreateIncidentFormProps) {
  const topology = useTopology();
  const graph = isTopologyCurrent(topology) ? topology.graph : null;
  const { handleError } = useUserManagement();
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<IncidentSeverity>("sev3");
  const [selection, setSelection] = useState<{ environmentId: string; ids: string[] }>({ environmentId: "", ids: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);

  const environmentChanged = selection.ids.length > 0 && graph !== null && selection.environmentId !== graph.environmentId;
  const missing = graph && !environmentChanged
    ? selection.ids.filter((id) => !graph.nodes.some((node) => node.id === id)) : [];
  const nodes = graph ? [...graph.nodes].sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id)) : [];

  function toggleNode(id: string) {
    if (!graph || busy || uncertain || environmentChanged) return;
    setSelection((previous) => {
      const ids = previous.environmentId === graph.environmentId ? previous.ids : [];
      if (ids.includes(id)) return { environmentId: graph.environmentId, ids: ids.filter((item) => item !== id) };
      return { environmentId: graph.environmentId, ids: ids.length < MAX_INCIDENT_SEEDS ? [...ids, id] : ids };
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || uncertain) return;
    const result = validateIncidentCreation({ title, severity, environmentId: selection.environmentId || graph?.environmentId || "", seedNodeIds: selection.ids }, graph);
    if (!result.ok) { setError(result.error); return; }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const incident = await createIncident(result.payload, controller.signal);
      if (!controller.signal.aborted) onCreated(incident.id);
    } catch (failure) {
      if (controller.signal.aborted) return;
      handleError(failure);
      // POST has no idempotency key. A lost or malformed success response may
      // already have committed; require leaving this form and checking the list.
      const unknownOutcome = !(failure instanceof ApiError) || failure.status === 0
        || (failure.status >= 200 && failure.status < 300) || failure.status >= 500;
      setUncertain(unknownOutcome);
      const message = failure instanceof Error ? failure.message : "Cannot create incident.";
      setError(unknownOutcome ? `${message} Creation may have succeeded. Refresh the incident list before attempting another creation.` : message);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <MainCard title="Create incident">
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <fieldset disabled={busy || uncertain} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Title
            <Input required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Severity
            <NativeSelect value={severity} onChange={(event) => setSeverity(event.target.value as IncidentSeverity)}>
              {INCIDENT_SEVERITIES.map((value) => <NativeSelectOption key={value} value={value}>{value.toUpperCase()}</NativeSelectOption>)}
            </NativeSelect>
          </label>
          <fieldset className="flex flex-col gap-2 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">Origin nodes ({selection.ids.length}/{MAX_INCIDENT_SEEDS})</legend>
            {!graph ? <p role="status" className="text-sm text-muted-foreground">Waiting for current topology.</p> : (
              <>
                <p className="text-xs text-muted-foreground break-all">Environment: {graph.environmentId}</p>
                {environmentChanged && <p role="alert" className="text-sm text-destructive">The environment changed. Clear the selection and select the origin nodes again.</p>}
                {missing.length > 0 && <p role="alert" className="text-sm text-destructive">Some selected nodes disappeared: {missing.join(", ")}. Clear the selection to continue.</p>}
                {selection.ids.length > 0 && <Button type="button" variant="outline" size="sm" onClick={() => setSelection({ environmentId: graph.environmentId, ids: [] })}>Clear selection</Button>}
                {nodes.length === 0 && <p role="status" className="text-sm text-muted-foreground">No origin nodes are available.</p>}
                <div className="max-h-60 overflow-y-auto flex flex-col gap-2">
                  {nodes.map((node) => {
                    const checked = !environmentChanged && selection.ids.includes(node.id);
                    return (
                      <label key={node.id} className="flex items-start gap-2 text-sm break-all">
                        <input type="checkbox" checked={checked} disabled={environmentChanged || (!checked && selection.ids.length >= MAX_INCIDENT_SEEDS)} onChange={() => toggleNode(node.id)} />
                        <span>{node.label} <span className="text-xs text-muted-foreground">({node.kind} · {node.id})</span></span>
                      </label>
                    );
                  })}
                </div>
              </>
            )}
          </fieldset>
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2 justify-end">
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{uncertain ? "Close and refresh list" : "Cancel"}</Button>
          <Button type="submit" disabled={busy || uncertain || !graph || environmentChanged || missing.length > 0 || !selection.ids.length || !title.trim()}>{busy ? "Creating…" : "Create incident"}</Button>
        </div>
      </form>
    </MainCard>
  );
}
