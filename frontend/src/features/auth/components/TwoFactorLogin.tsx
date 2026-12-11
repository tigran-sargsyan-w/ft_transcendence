import { useRef, useState, type SubmitEvent } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError } from "@/services/api";
import { useAuth } from "../AuthContext";
import { validTwoFactorCode, verifyTwoFactor, type TwoFactorMethod } from "../two-factor-api";

export function TwoFactorLogin() {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [method, setMethod] = useState<TwoFactorMethod>("totp");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !validTwoFactorCode(method, code.trim())) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const user = await verifyTwoFactor(method, code.trim());
      setCode("");
      setUser(user);
      navigate("/dashboard", { replace: true });
    } catch (failure) {
      setCode("");
      setError(failure instanceof ApiError ? failure.message : "Verification failed. Try again or return to sign in.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Card className="w-full max-w-100">
      <CardHeader>
        <CardTitle>Two-factor verification</CardTitle>
        <CardDescription>{method === "totp" ? "Enter the six-digit code from your authenticator app." : "Enter one of your saved recovery codes."}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
          <label htmlFor="two-factor-login-code" className="text-sm font-medium">{method === "totp" ? "Authenticator code" : "Recovery code"}</label>
          <Input id="two-factor-login-code" type="text" inputMode={method === "totp" ? "numeric" : "text"}
            autoComplete="one-time-code" spellCheck={false} autoCapitalize="none" maxLength={method === "totp" ? 6 : 39}
            value={code} disabled={busy} onChange={event => setCode(event.target.value)} />
          <Button type="submit" disabled={busy || !validTwoFactorCode(method, code.trim())}>{busy ? "Verifying…" : "Verify"}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => {
            setMethod(method === "totp" ? "recovery" : "totp"); setCode(""); setError(null);
          }}>{method === "totp" ? "Use a recovery code" : "Use authenticator app"}</Button>
          <Button type="button" variant="link" disabled={busy} onClick={() => navigate("/", { replace: true })}>Back to sign in</Button>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </form>
      </CardContent>
    </Card>
  );
}
