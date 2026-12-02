import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { getMe } from "./auth";
import type { User } from "@/types/user";

type AuthState =
  | { status: "loading" }
  | { status: "authenticated"; user: User }
  | { status: "anonymous"; recoveryCodes?: string[] };

const AuthContext = createContext<{
  auth: AuthState;
  setUser: (user: User | null) => void;
  updateCurrentUser: (userId: string, user: User | null) => void;
  finishTwoFactorEnrollment: (userId: string, codes: string[]) => void;
} | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });

  useEffect(() => {
    getMe()
      .then((user) => setAuth({ status: "authenticated", user }))
      .catch(() => setAuth({ status: "anonymous" }));
  }, []);

  const setUser = useCallback((user: User | null) =>
    setAuth(user ? { status: "authenticated", user } : { status: "anonymous" }), []);

  const updateCurrentUser = useCallback((userId: string, user: User | null) => {
    setAuth((current) => current.status === "authenticated" && current.user.id === userId
      ? (user ? { status: "authenticated", user } : { status: "anonymous" })
      : current);
  }, []);

  // The backend revokes every session on enrollment. The response can arrive
  // after the realtime provider has already redirected us to the home page.
  // Keep the one-time codes in memory only, even across that route change.
  const finishTwoFactorEnrollment = useCallback((userId: string, codes: string[]) => {
    setAuth(current => current.status === "authenticated" && current.user.id !== userId
      ? current : { status: "anonymous", recoveryCodes: codes });
  }, []);

  return (
    <AuthContext.Provider value={{ auth, setUser, updateCurrentUser, finishTwoFactorEnrollment }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
