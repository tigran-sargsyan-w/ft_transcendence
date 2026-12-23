import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidEmail } from "../src/features/auth/email-validation.ts";

test("login and registration accept simple and tagged email addresses", () => {
  for (const address of ["a@b.co", "first.last+lab@dev.example.org"]) {
    assert.equal(isValidEmail(address), true, address);
  }
});

test("email validation rejects missing parts, multiple @ signs and embedded whitespace", () => {
  for (const address of ["", "a", "@b.co", "a@b", "a@.org", "a@b.", "a@@b.co", "a b@c.org"]) {
    assert.equal(isValidEmail(address), false, address);
  }
});
