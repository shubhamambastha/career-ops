import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, verifyPassword } from "../../gateway.mjs";

test("gateway password hash round-trips and rejects wrong passwords", () => {
  const h = hashPassword("hunter22");
  assert.ok(verifyPassword("hunter22", h));
  assert.ok(!verifyPassword("hunter23", h));
  assert.ok(!verifyPassword("hunter22", "garbage"));
  assert.notEqual(h, hashPassword("hunter22")); // salted
});
