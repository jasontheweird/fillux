import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing } from "../src/model/geom";
import { alignShapes, alignToOrigin, boundsOf, distributeShapes, snapMove, snapPoint } from "../editor/align";
import type { ProfileShape } from "../editor/model";

// a w x d box (h tall) whose near corner sits at (x, y, z)
const box = (id: number, x: number, y: number, w: number, d: number, h = 0, z = 0): ProfileShape => ({
  id, kind: "profile", profile: { outer: rectRing(w / 2, d / 2, w, d), holes: [] }, plane: { o: [x, y, z], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: h, radius: 0,
});
const mins = (ss: ProfileShape[], a: 0 | 1 | 2) => ss.map((s) => Math.round(boundsOf(s).min[a] * 1e6) / 1e6);

test("align starts, centres and ends on the selection", () => {
  const ss = [box(1, 0, 0, 10, 10), box(2, 30, 5, 20, 10), box(3, 12, 40, 4, 4)];
  assert.deepEqual(mins(alignShapes(ss, 0, "min") as ProfileShape[], 0), [0, 0, 0]);
  assert.deepEqual(mins(alignShapes(ss, 0, "max") as ProfileShape[], 0), [40, 30, 46]);       // all end at 50
  assert.deepEqual(mins(alignShapes(ss, 1, "mid") as ProfileShape[], 1), [17, 17, 20]);       // centre 22
});

test("the key object stays put and the others line up on it", () => {
  const ss = [box(1, 0, 0, 10, 10), box(2, 30, 5, 20, 10), box(3, 12, 40, 4, 4)];
  const out = alignShapes(ss, 0, "min", 2) as ProfileShape[];
  assert.deepEqual(mins(out, 0), [30, 30, 30]);
  assert.equal(out[1], ss[1]);
});

test("align on height lines up bottoms and tops of solids", () => {
  const ss = [box(1, 0, 0, 10, 10, 20, 0), box(2, 20, 0, 10, 10, 5, 8)];
  assert.deepEqual(alignShapes(ss, 2, "max").map((s) => boundsOf(s).max[2]), [20, 20]);
});

test("distribute spacing: equal gaps, the outer two stay", () => {
  const ss = [box(1, 0, 0, 10, 10), box(2, 13, 0, 10, 10), box(3, 60, 0, 20, 10)];
  assert.deepEqual(mins(distributeShapes(ss, 0) as ProfileShape[], 0), [0, 30, 60]);       // span 80, sizes 40: gaps of 20
});

test("distribute with a key keeps the key's gap", () => {
  const ss = [box(1, 0, 0, 10, 10), box(2, 14, 0, 10, 10), box(3, 60, 0, 10, 10)];
  assert.deepEqual(mins(distributeShapes(ss, 0, 2) as ProfileShape[], 0), [0, 14, 28]);    // gap 4 everywhere
});

test("smart guides snap a moving box onto another's edge or centre, with a guide", () => {
  const other = boundsOf(box(9, 100, 0, 20, 20));
  const r = snapMove(boundsOf(box(1, 0, 50, 10, 10)), [other], [88, 0, 0], [[0, 3], [1, 3]]);
  assert.deepEqual(r.d, [90, 0, 0]);                 // its end (10 + 88 = 98) is 2 short of the other's start (100)
  assert.equal(r.guides.length, 1);
});

test("a drawn corner snaps to another shape's start", () => {
  const r = snapPoint([98.5, 7, 0], [boundsOf(box(9, 100, 0, 20, 20))], [[0, 2], [1, 2]]);
  assert.deepEqual(r.p, [100, 7, 0]);
  assert.equal(r.guides.length, 1);
});

test("align to the origin: X/Y onto the axis line, Z against the floor; one shape is enough", () => {
  const ss = [box(1, 30, 12, 10, 10, 20, 5), box(2, -40, 3, 20, 10, 6, 9)];
  assert.deepEqual(mins(alignToOrigin(ss, 0, "min") as ProfileShape[], 0), [0, 0]);
  assert.deepEqual(alignToOrigin(ss, 0, "mid").map((s) => { const b = boundsOf(s); return (b.min[0] + b.max[0]) / 2; }), [0, 0]);
  assert.deepEqual(alignToOrigin(ss, 1, "max").map((s) => boundsOf(s).max[1]), [0, 0]);
  assert.deepEqual(mins(alignToOrigin(ss, 2, "min") as ProfileShape[], 2), [0, 0]);              // both on the floor
  assert.deepEqual(alignToOrigin(ss, 2, "max").map((s) => boundsOf(s).max[2]), [20, 20]);       // tops level with the tallest standing
  assert.deepEqual(mins(alignToOrigin([ss[1]], 0, "max") as ProfileShape[], 0), [-20]);          // a single shape
});
