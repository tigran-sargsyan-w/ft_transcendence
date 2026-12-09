import test from "node:test";
import assert from "node:assert/strict";
import { activeDashboardIncidents, criticalDashboardIncidents, incidentDashboardView } from "../src/features/incidents/dashboard-state.ts";

const now = Date.parse("2026-12-08T12:00:00Z");
const view = (incidents, phase = "ready", error = null) => incidentDashboardView({ incidents, phase, error }, now);
const incident = (status, resolvedAt = null) => ({ status, resolvedAt });

test("loading and failed initial incident snapshots never become false zero counts", () => {
  for (const phase of ["loading", "error"]) {
    const result = view(null, phase, phase === "error" ? "Backend unavailable" : null);
    assert.equal(result.incidents, null);
    assert.equal(result.openCount, null);
    assert.equal(result.resolvedCount, null);
    assert.equal(result.busy, phase === "loading");
  }
  assert.match(view(null, "error", "Backend unavailable").notice, /Backend unavailable.*No incident snapshot/);
});

test("a successful empty list gives authoritative zero counts", () => {
  const result = view([]);
  assert.deepEqual(result.incidents, []);
  assert.equal(result.openCount, 0);
  assert.equal(result.resolvedCount, 0);
  assert.equal(result.busy, false);
  assert.match(result.notice, /snapshot/);
});

test("refreshing and failed refresh preserve only the actual previous snapshot and label it", () => {
  const incidents = [{ id: "aaaaaaaa-1111-4111-8111-111111111111", ...incident("open") }];
  for (const phase of ["refreshing", "error"]) {
    const result = view(incidents, phase, phase === "error" ? "Network error" : null);
    assert.equal(result.incidents, incidents);
    assert.equal(result.openCount, 1);
    assert.match(result.notice, /last known incidents/);
  }
});

test("counts open incidents and only currently resolved incidents within the rolling seven days", () => {
  const result = view([
    incident("open"), incident("investigating"),
    incident("resolved", "2026-12-01T12:00:00Z"),
    incident("resolved", "2026-12-08T12:00:00Z"),
    incident("resolved", "2026-12-01T11:59:59Z"),
    incident("resolved", "2026-12-08T12:00:01Z"),
    incident("resolved", null),
    incident("open", "2026-12-07T12:00:00Z"),
  ]);
  assert.equal(result.openCount, 2);
  assert.equal(result.resolvedCount, 2);
});

test("active rows, critical banners and open-only counter use consistent mixed status data", () => {
  const incidents = [
    { id: "a", status: "open", severity: "sev1" },
    { id: "b", status: "investigating", severity: "sev1" },
    { id: "c", status: "investigating", severity: "sev2" },
    { id: "d", status: "resolved", severity: "sev1", resolvedAt: "2026-12-07T12:00:00Z" },
  ];
  const counters = view(incidents);
  assert.equal(counters.openCount, 1);
  assert.equal(counters.resolvedCount, 1);
  assert.deepEqual(activeDashboardIncidents(incidents).map((i) => i.id), ["a", "b", "c"]);
  assert.deepEqual(criticalDashboardIncidents(incidents).map((i) => i.id), ["a", "b"]);
  assert.deepEqual(activeDashboardIncidents(null), []);
  assert.deepEqual(criticalDashboardIncidents([]), []);
});
