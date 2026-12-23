import { Footer } from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { useAuth } from "../AuthContext";

// Shown when the startup session check failed: we cannot tell whether the
// visitor is signed in, so neither the login form nor a protected page fits.
export function SessionUnavailable() {
  const { retry } = useAuth();

  return (
    <div className="flex min-h-svh flex-col">
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <div role="alert" className="flex flex-col items-center gap-4">
          <h1 className="text-2xl font-semibold">Cannot verify your session</h1>
          <p className="max-w-sm text-muted-foreground">
            Check your connection and try again.
          </p>
        </div>
        <Button onClick={retry}>Retry</Button>
      </main>
      <Footer />
    </div>
  );
}
