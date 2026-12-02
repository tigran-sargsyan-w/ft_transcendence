import { useState, type FormEvent } from "react";
import { Lock, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { useUserManagement } from "../UserManagementContext";

export function ProfileForm() {
  const { profile, updateDisplayName, profileBusy } = useUserManagement();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(profile.displayName);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const valid = draft.trim().length >= 1 && draft.trim().length <= 64;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !valid || profileBusy) return;
    setError("");
    try {
      await updateDisplayName(draft);
      setEditing(false);
      setMessage("Display name updated.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Cannot update profile.");
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={save}>
      <Field>
        <FieldLabel htmlFor="display-name">Display name</FieldLabel>
        <Input id="display-name" value={editing ? draft : profile.displayName}
          readOnly={!editing || profileBusy} maxLength={64} required
          aria-invalid={editing && !valid}
          aria-describedby={editing ? "display-name-help" : undefined}
          onChange={(event) => setDraft(event.target.value)} />
        {editing && (
          <p id="display-name-help" className={valid ? "text-muted-foreground" : "text-destructive"}>
            Use 1–64 characters. Your display name is visible to other signed-in users.
          </p>
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor="profile-email">Email address <Lock className="size-3" aria-hidden="true" /></FieldLabel>
        <Input id="profile-email" type="email" value={profile.email} readOnly />
        <p className="text-muted-foreground">Private account information. Email changes are not supported.</p>
      </Field>
      <dl className="flex flex-col gap-1 text-sm">
        <dt className="text-muted-foreground">Member since</dt>
        <dd><time dateTime={profile.createdAt}>{new Date(profile.createdAt).toLocaleDateString()}</time></dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        {editing ? (
          <>
            <Button key="save-profile" size="lg" type="submit" disabled={!valid || profileBusy}>Save changes</Button>
            <Button key="cancel-edit" size="lg" type="button" variant="outline" disabled={profileBusy} onClick={() => { setEditing(false); setError(""); }}>Cancel</Button>
          </>
        ) : (
          <Button key="edit-profile" size="lg" type="button" variant="outline" disabled={profileBusy} onClick={(event) => {
            event.preventDefault();
            setDraft(profile.displayName);
            setMessage("");
            setError("");
            setEditing(true);
          }}><Pencil /> Edit profile</Button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    </form>
  );
}
