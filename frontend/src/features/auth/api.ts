import { api, ApiError } from "../../services/api.ts";
import type { User } from "@/types/user";

export interface Credentials {
  email: string;
  password: string;
}

export interface RegisterInput extends Credentials {
  displayName: string;
}

const AUTH_TIMEOUT_MS = 15_000;

const registerUser = (input: RegisterInput) =>
  api<User>("/auth/register", { method: "POST", body: JSON.stringify(input) });

export type LoginResult = User | { twoFactorRequired: true };

export async function loginUser(input: Credentials): Promise<LoginResult> {
  const result = await api<unknown>("/auth/login", {
    method: "POST", body: JSON.stringify(input), signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
  });
  if (result && typeof result === "object" && "twoFactorRequired" in result && result.twoFactorRequired === true) {
    return { twoFactorRequired: true };
  }
  if (isUser(result)) return result;
  throw new ApiError("INVALID_RESPONSE", "Invalid sign-in response", 200);
}

// Only registration errors should return the user to the sign-up form.
export async function registerAndLogin(input: RegisterInput): Promise<LoginResult | null> {
  await registerUser(input);
  const { email, password } = input;
  return loginUser({ email, password }).catch(() => null);
}

export async function logoutUser(): Promise<void> {
  try {
    await api<void>("/auth/logout", { method: "POST", signal: AbortSignal.timeout(AUTH_TIMEOUT_MS) });
  } catch (error) {
    // The protected endpoint returns 401 when the session is already gone.
    if (!(error instanceof ApiError && error.status === 401)) throw error;
  }
}

export const getMe = () => api<User>("/auth/me");

export type SessionCheck =
  | { status: "authenticated"; user: User }
  | { status: "anonymous" }
  | { status: "unavailable" };

function isUser(value: unknown): value is User {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const user = value as Record<string, unknown>;
  return typeof user.id === "string" && user.id.trim().length > 0
    && typeof user.email === "string" && user.email.trim().length > 0
    && typeof user.displayName === "string" && user.displayName.trim().length > 0
    && (user.avatarUrl === null || typeof user.avatarUrl === "string")
    && typeof user.createdAt === "string" && Number.isFinite(Date.parse(user.createdAt))
    && typeof user.updatedAt === "string" && Number.isFinite(Date.parse(user.updatedAt));
}

function readSession(data: unknown): SessionCheck {
  if (data && typeof data === "object" && "user" in data) {
    if (data.user === null) return { status: "anonymous" };
    if (isUser(data.user)) return { status: "authenticated", user: data.user };
  }
  return { status: "unavailable" };
}

let pendingCheck: Promise<SessionCheck> | null = null;

// StrictMode can mount twice. Share only the pending request so a retry starts fresh.
export function checkSession(): Promise<SessionCheck> {
  pendingCheck ??= api<unknown>("/auth/session", { signal: AbortSignal.timeout(AUTH_TIMEOUT_MS) })
    .then(readSession)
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
