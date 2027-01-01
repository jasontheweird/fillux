import { test } from "node:test";
import assert from "node:assert/strict";
import { addSaved, cleanSaved, loadSaved, removeSaved, storeSaved, SAVED_KEY } from "../editor/saved-colors";

test("saving a picked colour adds it once, upper-cased, and never black or white", () => {
  const a = addSaved([], "#12ab34");
  assert.deepEqual(a, ["#12AB34"]);
  assert.deepEqual(addSaved(a, "#12AB34"), ["#12AB34"]);
  assert.deepEqual(addSaved(a, "#ffffff"), ["#12AB34"]);
  assert.deepEqual(addSaved(a, "blue"), ["#12AB34"]);
});

test("a right-click removes a saved colour", () => {
  assert.deepEqual(removeSaved(["#12AB34", "#FF0000"], "#12ab34"), ["#FF0000"]);
});

test("saved colours survive a reload and a broken store gives an empty list", () => {
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  storeSaved(store, ["#12AB34"]);
  assert.deepEqual(loadSaved(store), ["#12AB34"]);
  mem.set(SAVED_KEY, "{not json");
  assert.deepEqual(loadSaved(store), []);
  assert.deepEqual(cleanSaved("nope"), []);
});
