import { test } from "node:test";
import assert from "node:assert/strict";
import { applyChange, memoryStorage, type StorageChange } from "../plugin/storage";

test("memoryStorage starts from the stored items and reports each change", () => {
  const changes: StorageChange[] = [];
  const s = memoryStorage({ "fillux-saved-colors": '["#123456"]' }, (c) => changes.push(c));
  assert.equal(s.getItem("fillux-saved-colors"), '["#123456"]');
  assert.equal(s.getItem("missing"), null);
  s.setItem("a", "1");
  s.removeItem("a");
  s.removeItem("never-there");
  assert.deepEqual(changes, [{ key: "a", value: "1" }, { key: "a", value: null }]);
  assert.equal(s.length, 1);
  assert.equal(s.key(0), "fillux-saved-colors");
});

test("clear removes every item and reports each removal", () => {
  const changes: StorageChange[] = [];
  const s = memoryStorage({ a: "1", b: "2" }, (c) => changes.push(c));
  s.clear();
  assert.equal(s.length, 0);
  assert.equal(changes.length, 2);
});

test("applyChange returns a new object and leaves the old one as it was", () => {
  const before = { a: "1" };
  const after = applyChange(before, { key: "b", value: "2" });
  assert.deepEqual(after, { a: "1", b: "2" });
  assert.deepEqual(before, { a: "1" });
  assert.deepEqual(applyChange(after, { key: "a", value: null }), { b: "2" });
});
