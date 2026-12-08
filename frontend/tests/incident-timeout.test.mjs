import test from "node:test";
import assert from "node:assert/strict";
import { listIncidents, getIncident, getTimeline, createIncident, updateIncident, addNote } from "../src/features/incidents/api.ts";

const id = "aaaaaaaa-1111-4111-8111-111111111111";
const draft = { title: "Database unavailable", severity: "sev1", environmentId: "env-dev", seedNodeIds: ["svc:db"] };

function setup(t) {
  const deadlines = [];
  const calls = [];
  t.mock.method(AbortSignal, "timeout", (ms) => {
    const controller = new AbortController();
    deadlines.push({ ms, controller });
    return controller.signal;
  });
  t.mock.method(globalThis, "fetch", (url, options) => {
    calls.push({ url, options });
    return new Promise((resolve, reject) => {
      if (options.signal.aborted) reject(options.signal.reason);
      else options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    });
  });
  return { deadlines, calls };
}

const expire = (deadline) => deadline.controller.abort(new DOMException("Timed out", "TimeoutError"));

test("all six incident endpoints have a finite deadline and never retry automatically", async (t) => {
  const { deadlines, calls } = setup(t);
  const requests = [() => listIncidents(), () => getIncident(id), () => getTimeline(id),
    () => createIncident(draft), () => updateIncident(id, { version: 1, severity: "sev2" }), () => addNote(id, "Note")];
  for (const [index, request] of requests.entries()) {
    const done = request();
    assert.equal(deadlines[index].ms, 15_000);
    assert.equal(calls[index].options.signal.aborted, false);
    expire(deadlines[index]);
    await assert.rejects(done, { code: "INCIDENT_REQUEST_TIMEOUT", status: 0 });
    assert.equal(calls[index].options.signal.aborted, true);
    assert.equal(calls.length, index + 1);
  }
});

test("navigation cancellation preserves the original abort instead of reporting a timeout", async (t) => {
  const { deadlines, calls } = setup(t);
  const caller = new AbortController();
  const done = getIncident(id, caller.signal);
  caller.abort();
  await assert.rejects(done, { name: "AbortError" });
  assert.equal(deadlines[0].controller.signal.aborted, false);
  assert.equal(calls[0].options.signal.aborted, true);
  assert.equal(calls.length, 1);
});

test("the deadline aborts a stalled response body as well as a stalled request", async (t) => {
  const { deadlines } = setup(t);
  globalThis.fetch.mock.mockImplementation(async (_url, { signal }) => ({
    ok: true, status: 201,
    json: () => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  }));
  const done = addNote(id, "Possibly committed");
  await Promise.resolve();
  expire(deadlines[0]);
  await assert.rejects(done, { code: "INCIDENT_REQUEST_TIMEOUT", status: 0 });
  assert.equal(globalThis.fetch.mock.callCount(), 1);
});
