import { test } from "node:test";
import assert from "node:assert/strict";
import { ellipseRing } from "../src/model/geom";
import { boxHandles, boxOf, resizeBox, scaleProfile } from "../editor/box-scale";

const b = { x0: 0, y0: 0, x1: 40, y1: 20 };

test("box: 8 handles, corners and side middles", () => {
  assert.equal(boxHandles(b).length, 8);
  assert.deepEqual(boxHandles(b).find((q) => q.h[0] === 1 && q.h[1] === 0)!.at, [40, 10]);
});

test("box: a corner handle sizes both ways, the opposite corner stays", () => {
  assert.deepEqual(resizeBox(b, [1, 1], [10, 5], false, false), { x0: 0, y0: 0, x1: 50, y1: 25 });
  assert.deepEqual(resizeBox(b, [-1, -1], [10, 5], false, false), { x0: 10, y0: 5, x1: 40, y1: 20 });
});

test("box: a side handle sizes one way only", () => {
  assert.deepEqual(resizeBox(b, [1, 0], [10, 99], false, false), { x0: 0, y0: 0, x1: 50, y1: 20 });
});

test("box: Shift keeps the proportions, Alt sizes from the centre", () => {
  const r = resizeBox(b, [1, 1], [40, 2], true, false);
  assert.equal((r.x1 - r.x0) / (r.y1 - r.y0), 2);
  assert.deepEqual(resizeBox(b, [1, 0], [10, 0], false, true), { x0: -10, y0: 0, x1: 50, y1: 20 });
});

test("box: never smaller than 1 and never turned inside out", () => {
  const r = resizeBox(b, [1, 1], [-100, -100], false, false);
  assert.ok(r.x1 - r.x0 >= 1 && r.y1 - r.y0 >= 1 && r.x0 === 0 && r.y0 === 0);
});

test("box: an ellipse scaled to a new box fills it exactly", () => {
  const p = { outer: ellipseRing(20, 10, 20, 10), holes: [] };
  const to = { x0: 0, y0: 0, x1: 60, y1: 60 };
  const nb = boxOf(scaleProfile(p, boxOf(p.outer), to).outer);
  assert.deepEqual([nb.x0, nb.y0, nb.x1, nb.y1].map((v) => Math.round(v * 1000) / 1000), [0, 0, 60, 60]);
});
