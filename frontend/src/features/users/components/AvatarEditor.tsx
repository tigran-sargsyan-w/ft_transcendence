import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Upload, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AVATAR_MIME_TYPES, readAvatarPreview } from "../avatar";
import { useUserManagement } from "../UserManagementContext";
import { UserAvatar } from "./UserAvatar";

export function AvatarEditor() {
  const { profile, updateAvatar, profileBusy } = useUserManagement();
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => () => { generation.current += 1; }, []);

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const request = ++generation.current;
    setError(null);
    setMessage("");
    setConfirmRemove(false);
    setPreview(null);
    setBusy(true);
    try {
      const url = await readAvatarPreview(file);
      if (generation.current === request) setPreview({ file, url });
    } catch (error) {
      if (generation.current === request)
        setError(error instanceof Error ? error.message : "Cannot preview this image.");
    } finally {
      if (generation.current === request) setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <UserAvatar user={{ ...profile, avatarUrl: preview?.url ?? profile.avatarUrl }} large />
        <div className="min-w-0 flex-1">
          <p className="break-words font-heading text-lg font-medium">{profile.displayName}</p>
          <p className="text-sm text-muted-foreground">{preview ? "Avatar preview" : "Account member"}</p>
        </div>
      </div>
      <input ref={input} type="file" accept={AVATAR_MIME_TYPES.join(",")} onChange={selectFile} hidden />
      <div className="flex flex-wrap gap-2">
        {preview ? (
          <>
            <Button size="lg" disabled={profileBusy} onClick={async () => {
              setError(null);
              try {
                await updateAvatar(preview.file);
                setPreview(null);
                setMessage("Avatar updated.");
              } catch (error) {
                setError(error instanceof Error ? error.message : "Cannot upload avatar.");
              }
            }}>{profileBusy ? "Saving…" : "Save avatar"}</Button>
            <Button size="lg" variant="outline" disabled={profileBusy} onClick={() => { setPreview(null); setError(null); }}>Cancel</Button>
          </>
        ) : confirmRemove ? (
          <>
            <Button size="lg" variant="destructive" disabled={profileBusy} onClick={async () => {
              setError(null);
              try {
                await updateAvatar(null);
                setConfirmRemove(false);
                setMessage("Avatar removed.");
              } catch (error) {
                setError(error instanceof Error ? error.message : "Cannot remove avatar.");
              }
            }}>Confirm removal</Button>
            <Button size="lg" variant="outline" disabled={profileBusy} onClick={() => { setConfirmRemove(false); setError(null); }}>Cancel</Button>
          </>
        ) : (
          <>
            <Button size="lg" variant="outline" disabled={busy || profileBusy} onClick={() => input.current?.click()}>
              <Upload /> {busy ? "Reading image…" : "Change avatar"}
            </Button>
            <Button size="lg" variant="outline" disabled={busy || profileBusy || !profile.avatarUrl} onClick={() => {
              setError(null);
              setMessage("");
              setConfirmRemove(true);
            }}><Trash2 /> Remove avatar</Button>
          </>
        )}
      </div>
      <p className="text-sm text-muted-foreground">JPEG, PNG or WebP. Maximum 2 MiB and 4096 × 4096 pixels.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    </div>
  );
}
