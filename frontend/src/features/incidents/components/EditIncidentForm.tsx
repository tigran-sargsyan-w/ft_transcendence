import { useState, type FormEvent } from "react";
import { MainCard } from "@/components/cards/MainCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getInitial } from "@/lib/user";
import { commanderChoices } from "../presentation";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useUserManagement } from "@/features/users/UserManagementContext";
import { searchUsers } from "@/features/users/api";
import { useUserQuery } from "@/features/users/useUserQuery";
import type { UserRef } from "@/types/user";
import type { Incident, IncidentSeverity, IncidentStatus } from "../types";
import type { IncidentChanges } from "../api";
import type { IncidentSaveResult } from "../room-state";
import { INCIDENT_SEVERITIES, INCIDENT_STATUSES, isPlainText, validateIncidentEdit } from "../validation";

interface EditIncidentFormProps {
  incident: Incident;
  disabled: boolean;
  onSave: (changes: IncidentChanges) => Promise<IncidentSaveResult>;
  onCancel: () => void;
}

export function EditIncidentForm({ incident, disabled, onSave, onCancel }: EditIncidentFormProps) {
  const { profile } = useUserManagement();
  const [base, setBase] = useState(incident);
  const [title, setTitle] = useState(incident.title);
  const [severity, setSeverity] = useState(incident.severity);
  const [status, setStatus] = useState(incident.status);
  const [commander, setCommander] = useState<UserRef>(incident.commander);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewRequired, setReviewRequired] = useState(false);
  const query = search.trim();
  const key = query.length >= 2 && query.length <= 64 && isPlainText(query) ? query : "";
  const { data, loading, error: searchError, retry } = useUserQuery(key, searchUsers, 300);
  const choices = commanderChoices(data ?? [], commander);
  const needsReview = reviewRequired || incident.version !== base.version;
  const blocked = disabled || busy || needsReview;
  const draft = { title, severity, status, commanderId: commander.id };
  const validation = validateIncidentEdit(base, draft);

  function reset() {
    setBase(incident);
    setTitle(incident.title);
    setSeverity(incident.severity);
    setStatus(incident.status);
    setCommander(incident.commander);
    setSearch("");
    setError(null);
    setReviewRequired(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked) return;
    if (!validation.ok) { setError(validation.error); return; }
    setBusy(true);
    setError(null);
    try {
      const result = await onSave(validation.payload);
      if (result.kind === "saved") onCancel();
      else if (result.kind === "conflict" || result.kind === "error") {
        setError(result.message);
        setReviewRequired(result.kind === "conflict");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <MainCard title="Edit incident">
      <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
        {needsReview && <div role="alert" className="flex flex-col gap-2 text-sm text-destructive">
          <p>Review the latest incident before making another update. Your previous draft will not be submitted automatically.</p>
          <Button type="button" variant="outline" disabled={disabled || busy} onClick={reset}>Load current values (discard draft)</Button>
        </div>}
        <fieldset disabled={blocked} className="grid gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">Title
            <Input required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">Severity
            <NativeSelect value={severity} onChange={(event) => setSeverity(event.target.value as IncidentSeverity)}>
              {INCIDENT_SEVERITIES.map((value) => <NativeSelectOption key={value} value={value}>{value.toUpperCase()}</NativeSelectOption>)}
            </NativeSelect>
          </label>
          <label className="flex flex-col gap-1 text-sm">Status
            <NativeSelect value={status} onChange={(event) => setStatus(event.target.value as IncidentStatus)}>
              {INCIDENT_STATUSES.map((value) => <NativeSelectOption key={value} value={value}>{value}</NativeSelectOption>)}
            </NativeSelect>
          </label>
          <div className="flex flex-col gap-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span>Selected commander:</span>
              <Avatar size="sm">
                <AvatarImage src={commander.avatarUrl ?? undefined} alt="" />
                <AvatarFallback>{getInitial(commander)}</AvatarFallback>
              </Avatar>
              <strong className="break-all">{choices.selectedLabel}</strong>
            </div>
            <Button type="button" variant="outline" onClick={() => setCommander(profile)}>Assign to me</Button>
            <label className="flex flex-col gap-1">Find commander by display name
              <Input type="search" value={search} maxLength={64} onChange={(event) => setSearch(event.target.value)} />
            </label>
            {search && !key && <p role="status" className="text-muted-foreground">Enter 2–64 valid characters.</p>}
            {loading && <p role="status">Searching…</p>}
            {searchError && <p role="alert" className="text-destructive">{searchError.message} <Button type="button" variant="outline" onClick={retry}>Retry</Button></p>}
            {data && data.length === 0 && <p role="status">No matching users.</p>}
            {data && data.length > 0 && <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
              {choices.options.map(({ user, label }) => <Button type="button" key={user.id} variant={commander.id === user.id ? "default" : "outline"}
                aria-pressed={commander.id === user.id} onClick={() => setCommander(user)} className="h-auto min-h-9 whitespace-normal justify-start text-left">
                <Avatar size="sm">
                  <AvatarImage src={user.avatarUrl ?? undefined} alt="" />
                  <AvatarFallback>{getInitial(user)}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 break-all">{label}</span>
              </Button>)}
            </div>}
          </div>
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2 justify-end">
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button type="submit" disabled={blocked || !validation.ok}>{busy ? "Saving…" : "Save changes"}</Button>
        </div>
      </form>
    </MainCard>
  );
}
