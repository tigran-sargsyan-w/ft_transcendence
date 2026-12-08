import test from "node:test";
import assert from "node:assert/strict";
import { startTopologySubscription, isTopologyCurrent } from "../src/features/topology/subscription.ts";

const time = "2026-12-05T09:00:00.000Z";
const node = (id, status = "healthy") => ({ id, kind: "service", label: id, status });
const snapshot = (changes = {}) => ({
  schemaVersion: 1, environmentId: "env_local_compose", capturedAt: time,
  epoch: "epoch-a", revision: 10, nodes: [node("a")], edges: [], ...changes,
});
const delta = (changes = {}) => ({
  epoch: "epoch-a", baseRevision: 10, revision: 11,
  operations: [{ op: "node.upsert", node: node("a", "down") }], ...changes,
});
const ack = { data: { environmentId: "env_local_compose" } };
const current = { stale: false, since: null };
const stale = { stale: true, since: time };

function harness({ connected = true } = {}) {
  const listeners = new Map();
  const commands = [];
  const timers = new Map();
  const states = [];
  let now = 0;
  let nextTimer = 0;
  const transport = {
    connected, active: true,
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(listener);
    },
    off(event, listener) { listeners.get(event)?.delete(listener); },
    send(command, callback) {
      assert.equal(this.connected, true);
      commands.push({ command, callback });
    },
  };
  function schedule(callback, delay) {
    const id = ++nextTimer;
    timers.set(id, { callback, at: now + delay });
    return () => timers.delete(id);
  }
  function advance(ms) {
    const end = now + ms;
    while (true) {
      const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, timer] = next;
      now = timer.at;
      timers.delete(id);
      timer.callback();
    }
    now = end;
  }
  function event(name, value) {
    for (const listener of [...(listeners.get(name) ?? [])]) listener(value);
  }
  function message(name, payload) { event(name, { event: name, payload, timestamp: time }); }
  function answer(value = ack, error = null) { commands.at(-1).callback(error, value); }
  function synchronize(value = snapshot(), status = current) {
    answer();
    message("topology:snapshot", value);
    message("topology:status", status);
  }
  function connect() { transport.connected = true; event("connect"); }
  function disconnect() { transport.connected = false; event("disconnect"); }
  const stop = startTopologySubscription(transport, (state) => states.push(state), schedule);
  return {
    transport, listeners, commands, timers, states, advance, event, message, answer,
    synchronize, connect, disconnect, stop,
    get state() { return states.at(-1); },
  };
}

const names = (h) => h.commands.map(({ command }) => command);

test("subscribes on connect, not while disconnected, and waits for snapshot plus status", () => {
  const h = harness({ connected: false });
  assert.equal(h.state.phase, "connecting");
  assert.deepEqual(names(h), []);
  h.connect();
  assert.deepEqual(names(h), ["topology:subscribe"]);
  h.answer();
  h.message("topology:snapshot", snapshot());
  assert.equal(h.state.phase, "syncing");
  assert.equal(isTopologyCurrent(h.state), false);
  h.message("topology:status", current);
  assert.equal(h.state.phase, "ready");
  assert.equal(isTopologyCurrent(h.state), true);
  assert.equal(h.timers.size, 0);
});

test("subscribes immediately when mounted on an already connected shared socket", () => {
  const h = harness();
  assert.deepEqual(names(h), ["topology:subscribe"]);
  h.synchronize(snapshot({ nodes: [] }));
  assert.equal(isTopologyCurrent(h.state), true);
  assert.deepEqual(h.state.graph.nodes, []);
});

test("ignores pre-ack broadcasts and deltas while waiting for the authoritative snapshot", () => {
  const h = harness();
  h.message("topology:snapshot", snapshot({ revision: 9 }));
  h.message("topology:status", current);
  assert.equal(h.state.graph, null);
  h.answer();
  h.message("topology:delta", delta());
  h.message("topology:status", current);
  assert.equal(h.state.graph, null);
  h.message("topology:snapshot", snapshot());
  h.message("topology:status", current);
  assert.equal(h.state.graph.revision, 10);
  assert.equal(isTopologyCurrent(h.state), true);
});

test("applies contiguous deltas and never changes the snapshot timestamp", () => {
  const h = harness();
  h.synchronize();
  h.message("topology:delta", delta());
  assert.equal(h.state.graph.revision, 11);
  assert.equal(h.state.graph.nodes[0].status, "down");
  assert.equal(h.state.graph.lastSnapshotCapturedAt, time);
  assert.deepEqual(names(h), ["topology:subscribe"]);
});

test("detects a revision gap, sends one resync and ignores deltas until recovered", () => {
  const h = harness();
  h.synchronize();
  h.message("topology:delta", delta({ baseRevision: 12, revision: 13 }));
  h.message("topology:delta", delta({ baseRevision: 13, revision: 14 }));
  assert.deepEqual(names(h), ["topology:subscribe", "topology:resync"]);
  assert.equal(h.state.graph.revision, 10);
  assert.equal(isTopologyCurrent(h.state), false);
  h.synchronize(snapshot({ revision: 14 }));
  assert.equal(h.state.graph.revision, 14);
  assert.equal(isTopologyCurrent(h.state), true);
});

test("accepts unsolicited replacement snapshots without waiting for another collector status", () => {
  const h = harness();
  h.synchronize();
  h.message("topology:snapshot", snapshot({ revision: 15 }));
  assert.equal(h.state.graph.revision, 15);
  assert.equal(isTopologyCurrent(h.state), true);
  assert.equal(h.timers.size, 0);
});

test("preserves stale status until recovery status follows a replacement snapshot", () => {
  const h = harness();
  h.synchronize();
  h.message("topology:status", stale);
  assert.equal(h.state.phase, "ready");
  assert.equal(isTopologyCurrent(h.state), false);
  h.message("topology:snapshot", snapshot({ revision: 16 }));
  assert.deepEqual(h.state.collectorStatus, stale);
  assert.equal(isTopologyCurrent(h.state), false);
  h.message("topology:status", current);
  assert.equal(isTopologyCurrent(h.state), true);
});

test("resubscribes after disconnect and accepts a lower revision from a new epoch", () => {
  const h = harness();
  h.synchronize();
  h.disconnect();
  assert.equal(h.state.graph.revision, 10);
  assert.equal(h.state.phase, "disconnected");
  assert.equal(isTopologyCurrent(h.state), false);
  h.message("topology:delta", delta());
  assert.equal(h.state.graph.revision, 10);
  h.connect();
  assert.deepEqual(names(h), ["topology:subscribe", "topology:subscribe"]);
  h.synchronize(snapshot({ epoch: "epoch-b", revision: 1 }));
  assert.equal(h.state.graph.epoch, "epoch-b");
  assert.equal(h.state.graph.revision, 1);
  assert.equal(isTopologyCurrent(h.state), true);
});

test("ignores acknowledgements from previous connections", () => {
  const h = harness();
  const old = h.commands[0];
  h.disconnect();
  h.connect();
  old.callback(null, { error: { code: "FORBIDDEN" } });
  assert.equal(h.state.phase, "syncing");
  h.synchronize();
  assert.equal(isTopologyCurrent(h.state), true);
});

test("retries TOPOLOGY_UNAVAILABLE after exactly five seconds", () => {
  const h = harness();
  h.answer({ error: { code: "TOPOLOGY_UNAVAILABLE" } });
  assert.equal(h.state.phase, "unavailable");
  assert.equal(h.state.graph, null);
  h.advance(4999);
  assert.equal(h.commands.length, 1);
  h.advance(1);
  assert.equal(h.commands.length, 2);
  h.synchronize();
  assert.equal(isTopologyCurrent(h.state), true);
});

test("resync not subscribed falls back to a new subscribe, with bounded retry", () => {
  const h = harness();
  h.synchronize();
  h.message("topology:delta", delta({ epoch: "different" }));
  h.answer({ error: { code: "TOPOLOGY_NOT_SUBSCRIBED" } });
  assert.equal(h.state.error, "TOPOLOGY_NOT_SUBSCRIBED");
  h.advance(5000);
  assert.deepEqual(names(h), ["topology:subscribe", "topology:resync", "topology:subscribe"]);
});

test("handles acknowledgement timeout and missing snapshot/status without hanging", () => {
  for (const stage of ["ack", "snapshot", "status"]) {
    const h = harness();
    if (stage === "ack") h.answer(null, new Error("timeout"));
    else {
      h.answer();
      if (stage === "status") h.message("topology:snapshot", snapshot());
      h.advance(8000);
    }
    assert.equal(h.state.phase, "error");
    assert.equal(h.state.error, stage === "ack" ? "TOPOLOGY_ACK_TIMEOUT" : "TOPOLOGY_RESPONSE_TIMEOUT");
    assert.equal(isTopologyCurrent(h.state), false);
    h.advance(5000);
    h.synchronize();
    assert.equal(isTopologyCurrent(h.state), true);
  }
});

test("rejects malformed or wrong-environment snapshots and malformed acknowledgements", () => {
  for (const invalid of [null, snapshot({ environmentId: "other" }), snapshot({ revision: 0 })]) {
    const h = harness();
    h.answer();
    h.message("topology:snapshot", invalid);
    assert.equal(h.state.error, "INVALID_TOPOLOGY_SNAPSHOT");
    assert.equal(h.state.graph, null);
  }
  const h = harness();
  h.answer({ data: {} });
  assert.equal(h.state.error, "INVALID_RESPONSE");
});

test("malformed live delta or status triggers recovery rather than silently claiming current data", () => {
  for (const name of ["topology:delta", "topology:status"]) {
    const h = harness();
    h.synchronize();
    h.message(name, {});
    assert.equal(h.state.phase, "syncing");
    assert.equal(isTopologyCurrent(h.state), false);
    assert.equal(h.state.graph.revision, 10);
    assert.equal(h.commands.at(-1).command, "topology:resync");
  }
});

test("does not retry forbidden requests and backs off on command rate limiting", () => {
  const h = harness();
  h.answer({ error: { code: "TOO_MANY_REQUESTS" } });
  h.advance(9999);
  assert.equal(h.commands.length, 1);
  h.advance(1);
  assert.equal(h.commands.length, 2);
  h.answer({ error: { code: "FORBIDDEN" } });
  h.advance(30_000);
  assert.equal(h.commands.length, 2);
  assert.equal(h.state.error, "FORBIDDEN");
});

test("disconnect cancels scheduled retries; cleanup removes only owned listeners and ignores late callbacks", () => {
  const h = harness();
  const otherListener = () => {};
  h.transport.on("connect", otherListener);
  h.answer({ error: { code: "TOPOLOGY_UNAVAILABLE" } });
  h.disconnect();
  h.advance(10000);
  assert.equal(h.commands.length, 1);
  h.connect();
  const last = h.commands.at(-1);
  h.stop();
  const count = h.states.length;
  last.callback(null, ack);
  h.message("topology:snapshot", snapshot());
  h.advance(20_000);
  assert.equal(h.states.length, count);
  assert.equal(h.commands.length, 2);
  assert.equal(h.timers.size, 0);
  assert.deepEqual([...h.listeners.get("connect")], [otherListener]);
  assert.equal([...h.listeners].filter(([name]) => name !== "connect").every(([, callbacks]) => callbacks.size === 0), true);
  assert.equal(h.transport.connected, true);
});

test("connection errors leave socket reconnection ownership to RealtimeProvider", () => {
  const h = harness({ connected: false });
  h.event("connect_error");
  assert.equal(h.state.phase, "disconnected");
  h.transport.active = false;
  h.event("connect_error");
  assert.equal(h.state.phase, "unavailable");
  h.advance(30_000);
  assert.equal(h.commands.length, 0);
});

test("increments generation for resync/reconnect and collector outage, not ordinary deltas or snapshots", () => {
  const h = harness(); h.synchronize();
  const initial = h.state.generation;
  h.message("topology:delta", delta());
  h.message("topology:snapshot", snapshot({ revision: 12 }));
  assert.equal(h.state.generation, initial);
  h.message("topology:status", stale);
  assert.equal(h.state.generation, initial + 1);
  h.message("topology:status", stale);
  h.message("topology:snapshot", snapshot({ revision: 13 }));
  h.message("topology:status", current);
  assert.equal(h.state.generation, initial + 1);
  h.message("topology:delta", delta({ baseRevision: 15, revision: 16 }));
  h.synchronize(snapshot({ revision: 16 }));
  assert.equal(h.state.generation, initial + 2);
  h.disconnect(); h.connect(); h.synchronize(snapshot({ revision: 16 }));
  assert.equal(h.state.generation, initial + 3);
  h.stop();
});
