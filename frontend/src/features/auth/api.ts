import { api } from "../../services/api.ts";
import type { User } from "@/types/user";

export interface Credentials {
  email: string;
  password: string;
}

export interface RegisterInput extends Credentials {
  displayName: string;
}

export const registerUser = (input: RegisterInput) =>
  api<User>("/auth/register", { method: "POST", body: JSON.stringify(input) });

export type LoginResult = User | { twoFactorRequired: true };

export const loginUser = (input: Credentials) =>
  api<LoginResult>("/auth/login", { method: "POST", body: JSON.stringify(input) });

export const logoutUser = () => api<void>("/auth/logout", { method: "POST" });

export const getMe = () => api<User>("/auth/me");

export type SessionCheck =
  | { status: "authenticated"; user: User }
  | { status: "anonymous" }
  | { status: "unavailable" };

let pendingCheck: Promise<SessionCheck> | null = null;

// The startup check. /auth/session answers 200 even without a session, so an
// anonymous visit logs no error. Any failure (network, 5xx) means "unknown",
// not "logged out". Calls made while one is pending share it: StrictMode runs
// the startup effect twice in development.
export function checkSession(): Promise<SessionCheck> {
  pendingCheck ??= api<{ user: User | null }>("/auth/session")
    .then(({ user }): SessionCheck =>
      user ? { status: "authenticated", user } : { status: "anonymous" })
    .catch((): SessionCheck => ({ status: "unavailable" }))
    .finally(() => { pendingCheck = null; });
  return pendingCheck;
}

export interface AuthProviders {
  github: boolean;
}

export interface OAuthConnections {
  github: boolean;
  hasPassword: boolean;
}

export const getAuthProviders = (signal?: AbortSignal) =>
  api<AuthProviders>("/auth/providers", { signal });

export const getOAuthConnections = (signal?: AbortSignal) =>
  api<OAuthConnections>("/auth/oauth/connections", { signal });

export const linkGithub = (password: string) =>
  api<{ authorizationUrl: string }>("/auth/oauth/github/link", {
    method: "POST",
    body: JSON.stringify({ password }),
  });

export const unlinkGithub = (password: string) =>
  api<void>("/auth/oauth/github/link", {
    method: "DELETE",
    body: JSON.stringify({ password }),
  });
