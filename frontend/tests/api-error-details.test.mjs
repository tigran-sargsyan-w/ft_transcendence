import test from "node:test";
import assert from "node:assert/strict";
import { ApiError, api } from "../src/services/api.ts";

test("preserves structured incident version conflict details from the backend", async (t) => {
  const details = { id: "incident-1", version: 3, status: "resolved" };
  t.mock.method(globalThis, "fetch", async () => Response.json({
    error: { code: "INCIDENT_VERSION_CONFLICT", message: "Incident changed", details },
  }, { status: 409 }));
  await assert.rejects(api("/incidents/incident-1", {
    method: "PATCH", body: JSON.stringify({ version: 2, status: "investigating" }),
  }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, "INCIDENT_VERSION_CONFLICT");
    assert.equal(error.status, 409);
    assert.equal(error.message, "Incident changed");
    assert.deepEqual(error.details, details);
    return true;
  });
});

test("keeps errors without details backward compatible and preserves validation details", async (t) => {
  let response = Response.json({ error: { code: "UNAUTHORIZED", message: "Expired" } }, { status: 401 });
  t.mock.method(globalThis, "fetch", async () => response);
  await assert.rejects(api("/incidents"), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, "UNAUTHORIZED");
    assert.equal(error.status, 401);
    assert.equal(error.details, undefined);
    return true;
  });
  const details = { title: ["Title is required"] };
  response = Response.json({ error: { code: "VALIDATION_ERROR", message: "Invalid request", details } }, { status: 400 });
  await assert.rejects(api("/incidents"), (error) => {
    assert.equal(error.code, "VALIDATION_ERROR");
    assert.deepEqual(error.details, details);
    return true;
  });
});
