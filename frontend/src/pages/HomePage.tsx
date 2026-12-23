import { Footer } from "@/components/Footer";
import { Hero } from "@/components/Hero";
import { LoginCard } from "@/features/auth/components/LoginCard";
import { RegisterCard } from "@/features/auth/components/RegisterCard";
import { useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { RecoveryCodes } from "@/features/auth/components/RecoveryCodes";
import { useAuth } from "@/features/auth/AuthContext";
import { SessionUnavailable } from "@/features/auth/components/SessionUnavailable";

type Mode = "login" | "register";

export function HomePage() {
  const [mode, setMode] = useState<Mode>("login");
  const [registeredEmail, setRegisteredEmail] = useState<string>();
  const { auth, setUser } = useAuth();
  const [params] = useSearchParams();

  if (auth.status === "loading") return null;
  if (auth.status === "unavailable") return <SessionUnavailable />;

  if (auth.status === "authenticated")
    return <Navigate to="/dashboard" replace />;

  return (
    <div className="flex min-h-svh flex-col">
      <main className="flex flex-col gap-6 md:flex-row justify-center align-middle p-6 flex-1 w-full">
        <div className="flex md:flex-1 justify-center items-center md:my-auto">
          <Hero />
        </div>
        <div className="flex md:flex-1 justify-center items-center md:my-auto">
          {auth.recoveryCodes ? (
            <RecoveryCodes codes={auth.recoveryCodes} onDone={() => { setUser(null); setMode("login"); }} signedOut />
          ) : mode === "login" || params.get("twoFactor") === "required" ? (
            <LoginCard registeredEmail={registeredEmail} onSwitch={() => {
              setRegisteredEmail(undefined);
              setMode("register");
            }} />
          ) : (
            <RegisterCard onSwitch={(email) => {
              setRegisteredEmail(email);
              setMode("login");
            }} />
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
