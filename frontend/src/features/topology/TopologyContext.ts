import { createContext, useContext } from "react";
import type { TopologySubscriptionState } from "./subscription.ts";

export const TopologyContext = createContext<TopologySubscriptionState | null>(null);

export function useTopology() {
  const context = useContext(TopologyContext);
  if (!context) throw new Error("useTopology must be used inside TopologyProvider");
  return context;
}
