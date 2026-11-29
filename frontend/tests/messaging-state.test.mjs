import test from "node:test";
import assert from "node:assert/strict";
import { compareMessages, mergeMessages, messageLength, peerFor, readMessageEvent, validMessage } from "../src/features/messaging/state.ts";

const message = (id, createdAt = "2026-11-29T10:00:00.000Z") => ({
  id, senderId: "a", recipientId: "b", clientMessageId: "client-" + id, content: "Hello", createdAt,
});

test("validates Unicode code points consistently with the 2000-character limit", () => {
  assert.equal(messageLength("😀".repeat(2000)), 2000);
  assert.equal(validMessage("😀".repeat(2000)), true);
  assert.equal(validMessage("😀".repeat(2001)), false);
  assert.equal(validMessage("✈️".repeat(1001)), false);
  for (const invalid of ["", " \n\t ", "\u00a0\ufeff", "a\0b", "\ud800"]) {
    assert.equal(validMessage(invalid), false);
  }
});

test("merges REST and realtime events without duplicates and sorts ties deterministically", () => {
  const a = message("a"), b = message("b"), c = message("c", "2026-11-29T10:01:00.000Z");
  assert.deepEqual(mergeMessages([c, b], [a, b], [c]), [a, b, c]);
  assert.equal(compareMessages(a, b), -1);
});

test("ignores messages for unrelated conversations and malformed event envelopes", () => {
  const a = message("a");
  assert.equal(peerFor(a, "a"), "b");
  assert.equal(peerFor(a, "b"), "a");
  assert.equal(peerFor(a, "c"), null);
  assert.equal(peerFor({ ...a, recipientId: "a" }, "a"), null);
  assert.deepEqual(readMessageEvent({ event: "message:created", payload: a }), a);
  for (const value of [null, {}, { event: "other", payload: a }, { event: "message:created", payload: { ...a, content: 1 } }, { event: "message:created", payload: { ...a, createdAt: "invalid" } }]) {
    assert.equal(readMessageEvent(value), null);
  }
});
