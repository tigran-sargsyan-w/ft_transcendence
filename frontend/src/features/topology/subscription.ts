import { readTopologyDelta, readTopologySnapshot, readTopologyStatus } from "./protocol.ts";
import { adoptTopologySnapshot, applyTopologyDelta } from "./state.ts";
import type { LiveTopologyState, TopologyStatus } from "./types.ts";

export type TopologyPhase = "connecting" | "syncing" | "ready" | "disconnected" | "unavailable" | "error";

export type TopologySubscriptionState = {
  phase: TopologyPhase;
  // Invalidate analyses even if React batches a loss and recovery at the same revision.
  generation: number;
  graph: LiveTopologyState | null;
  collectorStatus: TopologyStatus | null;
  error: string | null;
};

export const initialTopologySubscription: TopologySubscriptionState = {
  phase: "connecting", generation: 0, graph: null, collectorStatus: null, error: null,
};

export function isTopologyCurrent(state: TopologySubscriptionState): boolean {
  return state.phase === "ready" && state.graph !== null && state.collectorStatus?.stale === false;
}

type Command = "topology:subscribe" | "topology:resync";
type Listener = (value: unknown) => void;
type Schedule = (callback: () => void, delay: number) => () => void;

// The adapter deliberately cannot connect or disconnect the shared socket.
export interface TopologyTransport {
  readonly connected: boolean;
  readonly active: boolean;
  on(event: string, listener: Listener): void;
  off(event: string, listener: Listener): void;
  send(command: Command, callback: (error: unknown, response: unknown) => void): void;
}

const scheduleTimeout: Schedule = (callback, delay) => {
  const timer = setTimeout(callback, delay);
  return () => clearTimeout(timer);
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readAck(value: unknown): { environmentId: string } | { code: string } {
  if (record(value)) {
    if (record(value.error) && typeof value.error.code === "string") return { code: value.error.code };
    if (record(value.data) && typeof value.data.environmentId === "string" && value.data.environmentId.trim()) {
      return { environmentId: value.data.environmentId };
    }
  }
  return { code: "INVALID_RESPONSE" };
}

const nonRetryable = new Set(["UNAUTHORIZED", "FORBIDDEN", "VALIDATION_ERROR", "TOPOLOGY_UNKNOWN_ENVIRONMENT"]);
const RESPONSE_TIMEOUT_MS = 8_000;
const RETRY_MS = 5_000;

type Pending = { stage: "ack" | "snapshot" | "status"; environmentId?: string };

// One instance per authenticated application tree. A fresh subscription is
// required for every socket connection; the last graph can remain visible but
// is not current until the new snapshot AND status have been received.
export function startTopologySubscription(
  transport: TopologyTransport,
  publish: (state: TopologySubscriptionState) => void,
  schedule: Schedule = scheduleTimeout,
) {
  let state = initialTopologySubscription;
  let stopped = false;
  let pending: Pending | null = null;
  let cancelTimer: (() => void) | null = null;

  function update(changes: Partial<TopologySubscriptionState>) {
    if (stopped) return;
    state = { ...state, ...changes };
    publish(state);
  }

  function cancelPending() {
    cancelTimer?.();
    cancelTimer = null;
    pending = null;
  }

  function fail(code: string) {
    cancelPending();
    update({ phase: code === "TOPOLOGY_UNAVAILABLE" ? "unavailable" : "error", collectorStatus: null, error: code });
    if (!stopped && transport.connected && !nonRetryable.has(code)) {
      // A new subscribe also recovers a resync rejected as not subscribed.
      // Respect the gateway's ten-second command rate-limit window.
      cancelTimer = schedule(() => begin("topology:subscribe"), code === "TOO_MANY_REQUESTS" ? 10_000 : RETRY_MS);
    }
  }

  function begin(command: Command) {
    if (stopped || !transport.connected || pending) return;
    cancelPending();
    const request: Pending = { stage: "ack" };
    pending = request;
    update({ phase: "syncing", generation: state.generation + 1, collectorStatus: null, error: null });
    cancelTimer = schedule(() => {
      if (pending === request) fail("TOPOLOGY_RESPONSE_TIMEOUT");
    }, RESPONSE_TIMEOUT_MS);
    transport.send(command, (error, response) => {
      // Late callbacks from a disconnected socket or an expired request
      // cannot affect the current connection's synchronization.
      if (stopped || !transport.connected || pending !== request || request.stage !== "ack") return;
      if (error) { fail("TOPOLOGY_ACK_TIMEOUT"); return; }
      const ack = readAck(response);
      if ("code" in ack) { fail(ack.code); return; }
      request.environmentId = ack.environmentId;
      request.stage = "snapshot";
    });
  }

  function onConnect() {
    cancelPending();
    begin("topology:subscribe");
  }

  function onDisconnect() {
    cancelPending();
    update({ phase: "disconnected", collectorStatus: null, error: null });
  }

  function onConnectError() {
    cancelPending();
    update({ phase: transport.active ? "disconnected" : "unavailable", collectorStatus: null, error: "REALTIME_UNAVAILABLE" });
  }

  function onSnapshot(value: unknown) {
    if (stopped || !transport.connected) return;
    // Ignore broadcasts before the command acknowledgement and while waiting
    // for a retry. The acknowledged snapshot is authoritative for the room.
    if (pending?.stage === "ack" || (!pending && state.phase !== "ready")) return;
    const snapshot = readTopologySnapshot(value);
    if (!snapshot || (pending && snapshot.environmentId !== pending.environmentId)
        || (!pending && snapshot.environmentId !== state.graph?.environmentId)) {
      if (pending) fail("INVALID_TOPOLOGY_SNAPSHOT");
      else begin("topology:resync");
      return;
    }
    if (pending) pending.stage = "status";
    // Unsolicited snapshots do not necessarily have a following status event.
    // Preserve the last collector status until the server changes it.
    update({ graph: adoptTopologySnapshot(snapshot) });
  }

  function onDelta(value: unknown) {
    if (stopped || !transport.connected) return;
    if (pending?.stage === "status") { fail("INVALID_TOPOLOGY_SEQUENCE"); return; }
    if (pending || state.phase !== "ready" || !state.graph) return;
    const delta = readTopologyDelta(value);
    const result = delta && applyTopologyDelta(state.graph, delta);
    if (!result || result.kind === "resync") {
      begin("topology:resync");
      return;
    }
    update({ graph: result.state });
  }

  function onStatus(value: unknown) {
    if (stopped || !transport.connected) return;
    if (pending?.stage === "ack" || pending?.stage === "snapshot" || (!pending && state.phase !== "ready")) return;
    const collectorStatus = readTopologyStatus(value);
    if (!collectorStatus) {
      if (pending) fail("INVALID_TOPOLOGY_STATUS");
      else begin("topology:resync");
      return;
    }
    cancelPending();
    const generation = collectorStatus.stale && state.collectorStatus?.stale !== true
      ? state.generation + 1 : state.generation;
    update({ phase: "ready", generation, collectorStatus, error: null });
  }

  const listeners: [string, Listener][] = [
    ["connect", onConnect], ["disconnect", onDisconnect], ["connect_error", onConnectError],
    ["topology:snapshot", onSnapshot], ["topology:delta", onDelta], ["topology:status", onStatus],
  ];
  for (const [event, listener] of listeners) transport.on(event, listener);
  publish(state);
  if (transport.connected) onConnect();

  return () => {
    stopped = true;
    cancelPending();
    for (const [event, listener] of listeners) transport.off(event, listener);
    // The provider and authenticated socket share a lifetime. Socket.IO
    // leaves rooms on disconnect; do not disconnect or remove other listeners.
  };
}
