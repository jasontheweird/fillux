import { test } from "node:test";
import assert from "node:assert/strict";
import { cross, dot, extrudeProfile, rectRing, sub, type Mesh, type Plane } from "../src/model/geom";
import { pushSide, sidesOf } from "../editor/push-pull";

const floor: Plane = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
const volume = (m: Mesh) => Math.abs(m.faces.reduce((s, f) => {
  const all = [f.outer, ...f.holes.map((h) => h)];
  let v = 0;
  for (const r of all) for (let i = 1; i < r.length - 1; i++) v += dot(r[0], cross(r[i], r[i + 1])) * (r === f.outer ? 1 : 1);
  return s + v;
}, 0)) / 6;
const flat = (m: Mesh) => m.faces.every((f) => f.outer.every((p) => Math.abs(dot(sub(p, f.outer[0]), f.n)) < 1e-6));
const side = (m: Mesh, n: [number, number, number]) => sidesOf(m).filter((s) => dot(s.n, n) > 0.999).sort((a, b) => b.area - a.area)[0];   // the flat side, not a sliver of the corner beside it

test("push-pull: pulling the top of a box makes it taller", () => {
  const m = extrudeProfile({ outer: rectRing(0, 0, 20, 20), holes: [] }, floor, 10, 0);
  const r = pushSide(m, side(m, [0, 0, 1]), 5)!;
  assert.equal(Math.round(volume(r)), 20 * 20 * 15);
});

test("push-pull: pulling a side of a rounded box keeps its rounded corners whole", () => {
  const m = extrudeProfile({ outer: rectRing(0, 0, 40, 20), holes: [] }, floor, 10, 4);
  const r = pushSide(m, side(m, [1, 0, 0]), 6)!;
  assert.ok(r && flat(r));
  assert.equal(Math.round(volume(r) - volume(m)), Math.round(6 * 20 * 10) - 0, "the side face 20 high x 10 deep... grows by its straight width times the push");
});

test("push-pull: a triangle prism's slanted side slides its corners along the other sides", () => {
  const m = extrudeProfile({ outer: [[0, 0], [40, 0], [20, 30]], holes: [] }, floor, 10, 0);
  const s = sidesOf(m).find((q) => Math.abs(q.n[2]) < 1e-6 && q.n[0] > 0.1)!;
  const r = pushSide(m, s, 3)!;
  assert.ok(r && flat(r), "every face is still flat");
  assert.ok(volume(r) > volume(m));
});

test("push-pull: pushing a side in past the far side is refused", () => {
  const m = extrudeProfile({ outer: rectRing(0, 0, 20, 20), holes: [] }, floor, 10, 0);
  assert.equal(pushSide(m, side(m, [0, 0, 1]), -12), null);
});

test("push-pull: pushing a side of a cut solid in shrinks it cleanly, every face still flat", () => {
  // a box with a block taken out of one corner: its faces come back in pieces, the case that tore before
  const m = extrudeProfile({ outer: [[0, 0], [40, 0], [40, 30], [20, 30], [20, 20], [0, 20]], holes: [] }, floor, 10, 0);
  const s = side(m, [1, 0, 0]);
  const out = pushSide(m, s, 8)!, inn = pushSide(m, s, -8)!;
  assert.ok(flat(out) && flat(inn));
  assert.equal(Math.round(volume(out) - volume(m)), 8 * 30 * 10);
  assert.equal(Math.round(volume(m) - volume(inn)), 8 * 30 * 10);
});
