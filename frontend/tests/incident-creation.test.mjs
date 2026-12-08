import test from "node:test";
import assert from "node:assert/strict";
import { isPlainText, validateIncidentCreation } from "../src/features/incidents/validation.ts";

const graph = { environmentId: "env-dev", nodes: Array.from({ length: 51 }, (_, i) => ({ id: `node:${i}` })) };
const draft = { title: "  Database unavailable  ", severity: "sev3", environmentId: graph.environmentId, seedNodeIds: ["node:0", "node:1"] };

const validate = (changes = {}, topology = graph) => validateIncidentCreation({ ...draft, ...changes }, topology);

test("creates the exact supported payload with trimmed title and unique origin IDs", () => {
  assert.deepEqual(validate({ seedNodeIds: ["node:0", "node:1", "node:0"] }), {
    ok: true, payload: { ...draft, title: "Database unavailable" },
  });
});

test("rejects blank and oversized titles using UTF-16 length", () => {
  for (const title of ["   ", "x".repeat(201), "😀".repeat(101)]) assert.equal(validate({ title }).ok, false);
  assert.equal(validate({ title: "😀".repeat(100) }).ok, true);
});

test("rejects NUL and unpaired surrogates while allowing valid Unicode", () => {
  for (const title of ["bad\u0000text", "bad\ud800", "\udfff"]) {
    assert.equal(isPlainText(title), false);
    assert.equal(validate({ title }).ok, false);
  }
  assert.equal(isPlainText("Database 🔥"), true);
  assert.equal(validate({ title: "Database 🔥" }).ok, true);
});

test("accepts only the four supported severities", () => {
  for (const severity of ["sev1", "sev2", "sev3", "sev4"]) assert.equal(validate({ severity }).ok, true);
  assert.equal(validate({ severity: "sev5" }).ok, false);
});

test("requires current topology and the selected environment", () => {
  assert.equal(validate({}, null).ok, false);
  assert.equal(validate({ environmentId: "other-env" }).ok, false);
});

test("requires between one and fifty distinct origin nodes", () => {
  assert.equal(validate({ seedNodeIds: [] }).ok, false);
  assert.equal(validate({ seedNodeIds: graph.nodes.slice(0, 50).map((node) => node.id) }).ok, true);
  assert.equal(validate({ seedNodeIds: graph.nodes.map((node) => node.id) }).ok, false);
});

test("rejects missing origin nodes instead of silently dropping them", () => {
  assert.equal(validate({ seedNodeIds: ["node:0", "missing"] }).ok, false);
  assert.equal(validate({}, { ...graph, nodes: [{ id: "node:0" }] }).ok, false);
});
