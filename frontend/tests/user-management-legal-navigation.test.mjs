import assert from "node:assert/strict";
import { test } from "node:test";
import {
  shouldReturnToTwoFactor,
} from "../src/features/auth/legal-navigation.ts";

test("legal navigation preserves an active two-factor screen", () => {
  assert.equal(shouldReturnToTwoFactor({
    pathname: "/",
    search: "?twoFactor=required",
  }), true);
});

test("ordinary login and OAuth feedback do not imply two-factor verification", () => {
  for (const search of [
    "",
    "?oauth=failed",
    "?twoFactor=false",
    "?twoFactor=other",
  ]) {
    assert.equal(shouldReturnToTwoFactor({
      pathname: "/",
      search,
    }), false);
  }
});

test("both legal pages preserve the explicit two-factor return context", () => {
  for (const pathname of ["/privacy", "/terms"]) {
    assert.equal(shouldReturnToTwoFactor({
      pathname,
      search: "",
      state: { returnToTwoFactor: true },
    }), true);
  }
});

test("direct legal URLs and malformed navigation state do not restore two-factor verification", () => {
  for (const pathname of ["/privacy", "/terms"]) {
    for (const state of [
      undefined,
      null,
      true,
      {},
      { returnToTwoFactor: false },
      { returnToTwoFactor: "true" },
      { returnTo: "https://example.com" },
    ]) {
      assert.equal(shouldReturnToTwoFactor({
        pathname,
        search: "?twoFactor=required",
        state,
      }), false);
    }
  }
});

test("unrelated routes cannot supply a two-factor return context", () => {
  for (const pathname of [
    "/dashboard",
    "/profile",
    "/messages",
    "/unknown",
  ]) {
    assert.equal(shouldReturnToTwoFactor({
      pathname,
      search: "?twoFactor=required",
      state: { returnToTwoFactor: true },
    }), false);
  }
});
