import { useEffect, useState, type ReactNode } from "react";
import { io } from "socket.io-client";
import { useAuth } from "@/features/auth/AuthContext";
import { RealtimeContext, type RealtimeStatus } from "./RealtimeContext";

// One connection per authenticated application tree. Topology and incident
// features can subscribe to this socket without owning its lifecycle.
export function RealtimeProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const { updateCurrentUser } = useAuth();
  const [socket] = useState(() => io({ autoConnect: false, withCredentials: true }));
  const [status, setStatus] = useState<RealtimeStatus>("connecting");

  useEffect(() => {
    function connected() { setStatus("connected"); }
    function disconnected(reason: string) {
      setStatus("disconnected");
      // Session revocation/expiry forces a server disconnect. Try the cookie
      // once again; the server will refuse an expired or revoked session.
      if (reason === "io server disconnect") socket.connect();
    }
    function failed(error: Error & { data?: { code?: string } }) {
      if (error.data?.code === "UNAUTHORIZED") {
        updateCurrentUser(userId, null);
        return;
      }
      setStatus(socket.active ? "disconnected" : "unavailable");
    }
    socket.on("connect", connected);
    socket.on("disconnect", disconnected);
    socket.on("connect_error", failed);
    socket.connect();
    return () => {
      socket.off("connect", connected);
      socket.off("disconnect", disconnected);
      socket.off("connect_error", failed);
      socket.disconnect();
    };
  }, [socket, updateCurrentUser, userId]);

  return <RealtimeContext.Provider value={{ socket, status }}>{children}</RealtimeContext.Provider>;
}
