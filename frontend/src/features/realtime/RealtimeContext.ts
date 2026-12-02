import { createContext, useContext } from "react";
import type { Socket } from "socket.io-client";

export type RealtimeStatus = "connecting" | "connected" | "disconnected" | "unavailable";

export const RealtimeContext = createContext<{ socket: Socket; status: RealtimeStatus } | null>(null);

export function useRealtime() {
  const context = useContext(RealtimeContext);
  if (!context) throw new Error("useRealtime must be used inside RealtimeProvider");
  return context;
}
