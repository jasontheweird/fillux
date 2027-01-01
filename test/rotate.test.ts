import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing, type V3 } from "../src/model/geom";
import { boundsOf } from "../editor/align";
import { camera, type ProfileShape } from "../editor/model";
import { applyTurn, eulerOf, eulerTurn, ringAt, ringRadius, rotateShape, shownRings, snapped, thenTurn, trackballTurn, turnAngle, turnRing } from "../editor/rotate";
import { towardView } from "../editor/screen-handles";

const box: ProfileShape = { id: 1, kind: "profile", profile: { outer: rectRing(0, 0, 20, 10), holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 6, radius: 0 };
const near = (a: number[], b: number[], e = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < e, `${a} vs ${b}`));

test("a quarter turn about Z through the box's middle turns its plane and keeps the middle in place", () => {
  const b0 = boundsOf(box), mid: V3 = [0, 1, 2].map((a) => (b0.min[a] + b0.max[a]) / 2) as V3;
  const r = rotateShape(box, 2, Math.PI / 2, mid) as ProfileShape, b1 = boundsOf(r);
  near(r.plane.u, [0, 1, 0]); near(r.plane.v, [-1, 0, 0]); near(r.plane.n, [0, 0, 1]);
  near([b1.max[0] - b1.min[0], b1.max[1] - b1.min[1], b1.max[2] - b1.min[2]], [10, 20, 6]);   // its footprint swapped sides
  near([0, 1, 2].map((a) => (b1.min[a] + b1.max[a]) / 2), mid);
});

test("a quarter turn about X stands a floor box up on its side", () => {
  const r = rotateShape(box, 0, Math.PI / 2, [0, 0, 0]), b = boundsOf(r);                 // rectRing is centred on (0, 0)
  near([b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]], [20, 6, 10]);
});

test("three rings round the selection: the one under the pointer is grabbed; edge-on rings are not shown", () => {
  const { P } = camera("iso", 4, [400, 300]), b = boundsOf(box), pivot: V3 = [0, 1, 2].map((a) => (b.min[a] + b.max[a]) / 2) as V3, r = ringRadius(b);
  for (const a of [0, 1, 2] as const) {
    const on = turnRing(P, a, pivot, r)[9];
    assert.equal(ringAt(P, pivot, r, on), a);
  }
  assert.equal(ringAt(P, pivot, r, P(...pivot)), null);                    // the middle grabs nothing
  assert.deepEqual(shownRings(P, pivot), [0, 1, 2]);
  const front = camera("front", 4, [400, 300]).P;
  assert.deepEqual(shownRings(front, pivot), [1]);                         // from the Front only the Y ring is a ring
});

test("the angle is read in the plane of the turn; Shift snaps it to 15°", () => {
  const { P } = camera("iso", 4, [400, 300]), pivot: V3 = [0, 0, 0];
  const a = P(30, 0, 0), b = P(0, 30, 0);
  near([turnAngle(P, 2, pivot, a, b)], [Math.PI / 2]);
  near([snapped((37 * Math.PI) / 180, true)], [(30 * Math.PI) / 180]);
});

test("the trackball: a drag to the right rolls the front of the shapes to the right; turns put together stay turns", () => {
  const { P, C } = camera("iso", 4, [400, 300]), toward = towardView(C), pivot: V3 = [0, 0, 0];
  const m = trackballTurn(P, toward, pivot, [100, 100], [120, 100]);
  const front: V3 = [toward[0] * 10, toward[1] * 10, toward[2] * 10], moved = applyTurn(m, front);
  assert.ok(P(...moved)[0] > P(...front)[0], "the front went right");
  const two = thenTurn(m, m), v = applyTurn(two, [3, 4, 0]);
  near([Math.hypot(...v)], [5]);                                            // a turn keeps lengths
});

test("X, Y, Z angles make a turn and come back out of it", () => {
  const a: V3 = [0.3, -0.7, 2.1], back = eulerOf(eulerTurn(a));
  near(back, a);
  near(applyTurn(eulerTurn([0, 0, Math.PI / 2]), [1, 0, 0]), [0, 1, 0]);
});
