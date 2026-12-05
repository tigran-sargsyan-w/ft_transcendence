import { useEffect, useState, type ReactNode } from "react";
import { useRealtime } from "@/features/realtime/RealtimeContext";
import { TopologyContext } from "./TopologyContext";
import { initialTopologySubscription, startTopologySubscription } from "./subscription.ts";

export function TopologyProvider({ children }: { children: ReactNode }) {
  const { socket } = useRealtime();
  const [state, setState] = useState(initialTopologySubscription);

  useEffect(() => startTopologySubscription({
    get connected() { return socket.connected; },
    get active() { return socket.active; },
    on: (event, listener) => { socket.on(event, listener); },
    off: (event, listener) => { socket.off(event, listener); },
    send: (command, callback) => {
      // Never enqueue a topology command for a future connection.
      if (!socket.connected) { callback(new Error("Disconnected"), null); return; }
      const timed = socket.timeout(5_000);
      if (command === "topology:subscribe") timed.emit(command, {}, callback);
      else timed.emit(command, callback);
    },
  }, setState), [socket]);

  return <TopologyContext.Provider value={state}>{children}</TopologyContext.Provider>;
}
