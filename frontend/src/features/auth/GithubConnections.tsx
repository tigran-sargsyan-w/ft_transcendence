import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import { Github } from "lucide-react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/services/api";
import { getAuthProviders, getOAuthConnections, linkGithub, unlinkGithub, type OAuthConnections } from "./auth";
import { isGithubAuthorizationUrl, oauthFeedback } from "./oauth-ui";

export function GithubConnections() {
  const [params] = useSearchParams();
  const feedback = oauthFeedback(params.get("oauth"));
  const [connections, setConnections] = useState<OAuthConnections | null>(null);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([getOAuthConnections(controller.signal), getAuthProviders(controller.signal)])
      .then(([methods, providers]) => {
        if (controller.signal.aborted) return;
        setConnections(methods);
        setAvailable(providers.github === true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Cannot load sign-in methods.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!connections?.hasPassword || (!connections.github && !available) || busy) return;
    if (!password || password.length > 128) {
      setError("Enter your current password.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (connections.github) {
        await unlinkGithub(password);
        setPassword("");
        setConnections({ ...connections, github: false });
        setNotice("GitHub disconnected. You can still use email and password.");
      } else {
        const result = await linkGithub(password);
        setPassword("");
        if (!isGithubAuthorizationUrl(result.authorizationUrl)) {
          throw new Error("Invalid authorization URL");
        }
        window.location.assign(result.authorizationUrl);
        return;
      }
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Could not update sign-in methods.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p role="status" className="text-sm text-muted-foreground">Loading sign-in methods…</p>;
  if (!connections) return (
    <div className="flex flex-col items-start gap-2">
      <p role="alert" className="text-sm text-destructive">{error ?? "Cannot load sign-in methods."}</p>
      <Button type="button" variant="outline" onClick={() => { setError(null); setLoading(true); setRevision(value => value + 1); }}>Retry</Button>
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Github className="size-6" aria-hidden="true" />
        <div>
          <p className="font-medium">GitHub</p>
          <p className="text-sm text-muted-foreground">{connections.github ? "Connected" : "Not connected"}</p>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">Email and password: {connections.hasPassword ? "Available" : "Not configured"}</p>
      {!connections.hasPassword ? (
        <p className="text-sm">GitHub is your only sign-in method and cannot be disconnected.</p>
      ) : connections.github || available ? (
        <form className="flex flex-col items-start gap-2" onSubmit={submit} noValidate>
          <label htmlFor="github-confirm-password" className="text-sm font-medium">Confirm current password</label>
          <Input id="github-confirm-password" type="password" autoComplete="current-password"
            value={password} disabled={busy} onChange={event => setPassword(event.target.value)} />
          <Button type="submit" variant="outline" disabled={busy || !password}>
            {busy ? "Working…" : connections.github ? "Disconnect GitHub" : "Connect GitHub"}
          </Button>
          {!connections.github && <p className="text-xs text-muted-foreground">You will confirm access on GitHub. Your existing account and data will be preserved.</p>}
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">GitHub sign-in is currently unavailable.</p>
      )}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> :
        (notice || feedback) && <p className="text-sm" role="status">{notice ?? feedback}</p>}
    </div>
  );
}
