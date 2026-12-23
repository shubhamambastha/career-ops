import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, passwordPage, pickerPage, verifyPassword } from "../../gateway.mjs";
import { SWAP_STORAGE_SOURCE } from "../../src/lib/profile-storage.mjs";

test("gateway password hash round-trips and rejects wrong passwords", () => {
  const h = hashPassword("hunter22");
  assert.ok(verifyPassword("hunter22", h));
  assert.ok(!verifyPassword("hunter23", h));
  assert.ok(!verifyPassword("hunter22", "garbage"));
  assert.notEqual(h, hashPassword("hunter22")); // salted
});

test("picker links the signed-in profile home and asks the others for a password", () => {
  const html = pickerPage(["ann", "bob"], "ann");
  assert.match(html, /href="\/"[^]*ann[^]*Signed in/);
  assert.match(html, /href="\/login\?user=bob"/);
  assert.match(html, /href="\/logout"/);
  assert.doesNotMatch(pickerPage(["ann"], null), /\/logout|Signed in/);
  assert.doesNotMatch(passwordPage('"><script>x'), /<script>/);
});

test("switching profile never leaves one user's browser storage in another's", () => {
  const swap = new Function(`return ${SWAP_STORAGE_SOURCE}`)();
  const methods = {
    getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; },
    setItem(k, v) { this[k] = String(v); },
    removeItem(k) { delete this[k]; },
  };
  const store = Object.assign(Object.create(methods), { draft: "ann cv" });
  swap(store, "ann"); // first sign-in adopts what is already there
  assert.equal(store.getItem("draft"), "ann cv");
  swap(store, "bob");
  assert.equal(store.getItem("draft"), null);
  store.setItem("draft", "bob cv");
  swap(store, "ann");
  assert.equal(store.getItem("draft"), "ann cv");
  swap(store, "ann");
  swap(store, "bob");
  assert.equal(store.getItem("draft"), "bob cv");
});
