import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing } from "../src/model/geom";
import { boundsOf } from "../editor/align";
import { boxAxes, faceOf, pushFrom } from "../editor/box-face";
import { meshOf, type ProfileShape } from "../editor/model";

const plate: ProfileShape = { id: 1, kind: "profile", profile: { outer: rectRing(20, 2, 40, 4), holes: [] }, plane: { o: [5, 5, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 30, radius: 1 };
const same = (a: ProfileShape, b: ProfileShape) => { const p = boundsOf(a), q = boundsOf(b); [0, 1, 2].forEach((i) => { assert.ok(Math.abs(p.min[i] - q.min[i]) < 1e-6); assert.ok(Math.abs(p.max[i] - q.max[i]) < 1e-6); }); };

test("a standing plate pushed from its big front face: same box, that face now rounds", () => {
  const b = boxAxes(plate)!;
  const face = faceOf(b, [0, -1, 0])!;                    // the big face looking toward −Y
  assert.deepEqual(face, { axis: 1, side: -1 });
  const p = pushFrom({ ...plate, radius: 0 }, face)!;
  same(p, { ...plate, radius: 0 });
  assert.ok(Math.abs(p.thickness - 4) < 1e-9);
  assert.deepEqual(p.plane.n.map((x) => Math.round(x) + 0), [0, -1, 0]);
  assert.equal(p.radius, 0);                              // rounding on another face is dropped
  // rounding it now rounds the big face's corners: the box keeps its 4 cm depth, its corners are cut
  const r = meshOf({ ...p, radius: 8 }).faces.find((f) => Math.round(f.n[1]) === -1)!;
  assert.ok(r.outer.length > 4);
});

test("the top and the bottom keep the rounding; sloping strips are no face", () => {
  const b = boxAxes(plate)!;
  assert.equal(pushFrom(plate, { axis: 2, side: 1 }), plate);
  const flip = pushFrom(plate, { axis: 2, side: -1 })!;
  same(flip, plate); assert.equal(flip.radius, 1);
  assert.equal(faceOf(b, [0.7, 0.7, 0]), null);
});

test("only boxes: an L-shape is not one", () => {
  assert.equal(boxAxes({ ...plate, profile: { outer: [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]], holes: [] } }), null);
});
