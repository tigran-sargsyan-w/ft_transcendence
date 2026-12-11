import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/services/api";
import { useAuth } from "../AuthContext";
import { RecoveryCodes } from "./RecoveryCodes";
import { disableTwoFactor, enableTwoFactor, getTwoFactorStatus, regenerateRecoveryCodes, setupTwoFactor,
  validTwoFactorCode, type TwoFactorEnrollment, type TwoFactorMethod, type TwoFactorStatus } from "../two-factor-api";

type Action = "setup" | "enable" | "disable" | "regenerate";

export function TwoFactorSettings() {
  const { auth, updateCurrentUser, finishTwoFactorEnrollment } = useAuth();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [action, setAction] = useState<Action | null>(null);
  const [enrollment, setEnrollment] = useState<TwoFactorEnrollment | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [method, setMethod] = useState<TwoFactorMethod>("totp");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const userId = auth.status === "authenticated" ? auth.user.id : null;

  useEffect(() => {
    const controller = new AbortController();
    getTwoFactorStatus(controller.signal).then(result => {
      if (!controller.signal.aborted) setStatus(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Cannot load two-factor settings.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, userId]);

  function selectAction(next: Action | null) {
    setAction(next); setEnrollment(null); setCode(""); setPassword(""); setMethod("totp"); setError(null);
  }

  const needsPassword = Boolean(status?.hasPassword && action !== "enable");
  const canSubmit = Boolean(action && (!needsPassword || (password.length >= 8 && password.length <= 128))
    && (action === "setup" || validTwoFactorCode(method, code.trim())));

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || !status || !action || !canSubmit || lock.current) return;
    lock.current = true;
    setBusy(true); setError(null);
    const confirmation = needsPassword ? password : undefined;
    try {
      if (action === "setup") {
        const result = await setupTwoFactor(confirmation);
        setEnrollment(result); setAction("enable");
      } else if (action === "enable") {
        const result = await enableTwoFactor(code.trim());
        setEnrollment(null); setAction(null);
        // This provider survives session revocation and route unmounts.
        finishTwoFactorEnrollment(userId, result.recoveryCodes);
      } else if (action === "disable") {
        await disableTwoFactor(method, code.trim(), confirmation);
        selectAction(null);
        updateCurrentUser(userId, null);
      } else {
        const result = await regenerateRecoveryCodes(code.trim(), confirmation);
        setStatus({ ...status, recoveryCodesRemaining: result.recoveryCodes.length });
        setCodes(result.recoveryCodes); selectAction(null);
      }
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Could not update two-factor settings.");
    } finally {
      setPassword(""); setCode(""); setBusy(false); lock.current = false;
    }
  }

  if (loading) return <p role="status" className="text-sm text-muted-foreground">Loading two-factor settings…</p>;
  if (!status) return <div className="flex flex-col items-start gap-2">
    <p role="alert" className="text-sm text-destructive">{error ?? "Cannot load two-factor settings."}</p>
    <Button type="button" variant="outline" onClick={() => { setError(null); setLoading(true); setRevision(value => value + 1); }}>Retry</Button>
  </div>;
  if (codes) return <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">Status: {status.enabled ? "Enabled" : "Disabled"}</p>
      {status.enabled && <p className="text-sm text-muted-foreground">Recovery codes remaining: {status.recoveryCodesRemaining}</p>}
      {!action ? <div className="flex flex-wrap gap-2">
        {status.enabled ? <>
          <Button type="button" variant="outline" onClick={() => selectAction("regenerate")}>Regenerate recovery codes</Button>
          <Button type="button" variant="outline" onClick={() => selectAction("disable")}>Disable 2FA</Button>
        </> : <Button type="button" variant="outline" onClick={() => selectAction("setup")}>Enable 2FA</Button>}
      </div> : (
        <form onSubmit={submit} noValidate className="flex flex-col items-start gap-3">
          {action === "setup" && !status.hasPassword && <p className="text-sm">Sign in with GitHub again if your session is older than five minutes.</p>}
          {(action === "enable" || action === "disable") && <p className="text-sm text-muted-foreground">You will be signed out of all sessions when this change succeeds.</p>}
          {action === "regenerate" && <p className="text-sm">This replaces all your previous recovery codes.</p>}
          {action === "enable" && enrollment && <div className="flex w-full flex-col gap-2">
            <p className="text-sm">Scan the QR code with your authenticator app, or enter the setup key manually. Complete setup within five minutes.</p>
            <div className="w-fit rounded-md bg-white p-3"><QRCodeSVG value={enrollment.uri} size={192} level="M" title="Authenticator setup QR code" /></div>
            <p className="text-xs text-muted-foreground">Manual setup key (keep private)</p>
            <code className="break-all select-text rounded border p-2 text-sm">{enrollment.secret}</code>
          </div>}
          {needsPassword && <>
            <label htmlFor="two-factor-settings-password" className="text-sm font-medium">Confirm current password</label>
            <Input id="two-factor-settings-password" type="password" autoComplete="current-password" maxLength={128}
              value={password} disabled={busy} onChange={event => setPassword(event.target.value)} />
          </>}
          {action !== "setup" && <>
            <label htmlFor="two-factor-settings-code" className="text-sm font-medium">{method === "totp" ? "Authenticator code" : "Recovery code"}</label>
            <Input id="two-factor-settings-code" type="text" inputMode={method === "totp" ? "numeric" : "text"}
              autoComplete="one-time-code" spellCheck={false} autoCapitalize="none" maxLength={method === "totp" ? 6 : 39}
              value={code} disabled={busy} onChange={event => setCode(event.target.value)} />
            {action === "disable" && <Button type="button" variant="link" disabled={busy} onClick={() => {
              setMethod(method === "totp" ? "recovery" : "totp"); setCode(""); setError(null);
            }}>{method === "totp" ? "Use a recovery code" : "Use authenticator app"}</Button>}
          </>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !canSubmit}>{busy ? "Working…" : action === "setup" ? "Set up authenticator" : action === "enable" ? "Verify and enable" : action === "disable" ? "Confirm disable" : "Regenerate codes"}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => selectAction(null)}>Cancel</Button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
