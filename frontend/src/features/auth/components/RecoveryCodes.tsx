import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

// Codes are displayed once, never written to browser storage or a URL.
export function RecoveryCodes({ codes, onDone, signedOut = false }: {
  codes: string[];
  onDone: () => void;
  signedOut?: boolean;
}) {
  const [saved, setSaved] = useState(false);
  return (
    <Card className="w-full max-w-lg">
      <CardHeader>
        <CardTitle>Save your recovery codes</CardTitle>
        <CardDescription>Each code works once. Keep them somewhere safe, separate from your authenticator. They will not be shown again.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {signedOut && <p className="text-sm">Two-factor authentication is enabled. All sessions have been signed out. Save your codes before signing in again.</p>}
        <div className="select-text rounded-md border p-3 font-mono text-xs">
          {codes.map(code => <div key={code} className="break-all py-1">{code}</div>)}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={saved} onChange={event => setSaved(event.target.checked)} />
          I have saved my recovery codes.
        </label>
        <Button type="button" disabled={!saved} onClick={onDone}>{signedOut ? "Continue to sign in" : "Done"}</Button>
      </CardContent>
    </Card>
  );
}
