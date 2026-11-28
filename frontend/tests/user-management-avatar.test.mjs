import { test } from "node:test";
import assert from "node:assert/strict";
import { validateAvatarFile, validateAvatarDimensions, MAX_AVATAR_BYTES } from "../src/features/users/avatar.ts";

test("avatar file constraints accept supported MIME types and exact 2 MiB boundary", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp"])
    assert.equal(validateAvatarFile({ type, size: MAX_AVATAR_BYTES }), null);
  assert.ok(validateAvatarFile({ type: "image/svg+xml", size: 128 }));
  assert.ok(validateAvatarFile({ type: "image/png", size: 0 }));
  assert.ok(validateAvatarFile({ type: "image/png", size: MAX_AVATAR_BYTES + 1 }));
});

test("avatar dimension constraints accept 4096 and reject invalid sizes", () => {
  assert.equal(validateAvatarDimensions(4096, 4096), null);
  assert.ok(validateAvatarDimensions(4097, 1));
  assert.ok(validateAvatarDimensions(1, 4097));
  assert.ok(validateAvatarDimensions(0, 1));
});
