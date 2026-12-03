import { api } from "../../services/api.ts";
import type { User } from "@/types/user";
import type { LoginResult } from "./auth.ts";

export type TwoFactorMethod = "totp" | "recovery";
export interface TwoFactorStatus {
  enabled: boolean;
  hasPassword: boolean;
  recoveryCodesRemaining: number;
}
export interface TwoFactorEnrollment { secret: string; uri: string }
interface RecoveryCodesResult { recoveryCodes: string[] }

export function isTwoFactorRequired(result: LoginResult): result is { twoFactorRequired: true } {
  return "twoFactorRequired" in result && result.twoFactorRequired === true;
}

export function validTwoFactorCode(method: TwoFactorMethod, code: string): boolean {
  return method === "totp" ? /^\d{6}$/.test(code) && code.length === 6
    : /^[0-9a-f]{16}\.[A-Za-z0-9_-]{22}$/.test(code) && code.length === 39;
}

const post = <T>(path: string, input: object) =>
  api<T>(`/auth/2fa/${path}`, { method: "POST", body: JSON.stringify(input), cache: "no-store" });

export const getTwoFactorStatus = (signal?: AbortSignal) =>
  api<TwoFactorStatus>("/auth/2fa/status", { signal, cache: "no-store" });
export const setupTwoFactor = (password?: string) =>
  post<TwoFactorEnrollment>("setup", { password });
export const enableTwoFactor = (code: string) =>
  post<RecoveryCodesResult>("enable", { code });
export const disableTwoFactor = (method: TwoFactorMethod, code: string, password?: string) =>
  post<void>("disable", { method, code, password });
export const regenerateRecoveryCodes = (code: string, password?: string) =>
  post<RecoveryCodesResult>("recovery-codes", { code, password });
export const verifyTwoFactor = (method: TwoFactorMethod, code: string) =>
  post<User>("verify", { method, code });
