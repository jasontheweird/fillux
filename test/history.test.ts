import { test } from "node:test";
import assert from "node:assert/strict";
import { history } from "../editor/history";

const setup = () => { let state = "a"; const h = history(() => state, (s) => { state = s; }); return { h, get: () => state, set: (s: string) => { state = s; } }; };

test("undo goes back a step and redo forward again", () => {
  const { h, get, set } = setup();
  h.snapshot(); set("b"); h.settle();
  h.snapshot(); set("c"); h.settle();
  h.step(true); assert.equal(get(), "b");
  h.step(true); assert.equal(get(), "a");
  h.step(false); assert.equal(get(), "b");
  h.step(false); assert.equal(get(), "c");
});

test("a click that changes nothing keeps redo working; a real change clears it", () => {
  const { h, get, set } = setup();
  h.snapshot(); set("b"); h.settle();
  h.step(true); assert.equal(get(), "a");
  h.snapshot(); h.settle();                                                // a click on a shape, nothing moved
  h.step(false); assert.equal(get(), "b");
  h.step(true); h.snapshot(); set("x"); h.settle();                        // an edit after undo: redo is gone
  h.step(false); assert.equal(get(), "x");
});
