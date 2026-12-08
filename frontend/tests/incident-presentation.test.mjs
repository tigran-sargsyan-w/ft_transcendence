import test from "node:test";
import assert from "node:assert/strict";
import { commanderChoices, timelineStyles } from "../src/features/incidents/presentation.ts";

const user = (id, displayName) => ({ id, displayName, avatarUrl: null });
const first = user("aaaaaaaa-1111-4111-8111-111111111111", "Alex");
const second = user("bbbbbbbb-1111-4111-8111-222222222222", "alex");
const third = user("cccccccc-1111-4111-8111-333333333333", "Sam");

test("unique commander names have no visible identifier and keep their selection identity", () => {
  const result = commanderChoices([first, third], first);
  assert.deepEqual(result.options.map((option) => option.label), ["Alex", "Sam"]);
  assert.equal(result.options[0].user, first);
  assert.equal(result.selectedLabel, "Alex");
});

test("same-name candidates use distinct suffixes including a selected user absent from results", () => {
  const result = commanderChoices([second, third], first);
  assert.equal(result.selectedLabel, "Alex · 11111111");
  assert.equal(result.options[0].label, "alex · 22222222");
  assert.equal(result.options[1].label, "Sam");
});

test("colliding suffixes fall back to unique full IDs only for ambiguous names", () => {
  const collision = user("dddddddd-1111-4111-8111-111111111111", "Alex");
  const result = commanderChoices([first, collision, third], first);
  assert.equal(result.options[0].label, `Alex · ${first.id}`);
  assert.equal(result.options[1].label, `Alex · ${collision.id}`);
  assert.equal(result.options[2].label, "Sam");
});

test("timeline categories have distinct marker colors shared with their labels and filters", () => {
  const colors = Object.values(timelineStyles).map(({ dot, text, pill }) => {
    const color = dot.split(" ")[0].split("-")[1];
    assert.match(text, new RegExp(`^text-${color}-`));
    assert.match(pill, new RegExp(`^bg-${color}-`));
    return color;
  });
  assert.equal(new Set(colors).size, colors.length);
  assert.equal(colors[0], "gray");
});
