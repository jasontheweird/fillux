import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing } from "../src/model/geom";
import { booleans3d } from "../editor/booleans";
import { asProfiles } from "../editor/prism";
import type { MeshShape, ProfileShape } from "../editor/model";

const box = (id: number, x: number, y: number, w: number, d: number, h: number, z = 0): ProfileShape => ({
  id, kind: "profile", profile: { outer: rectRing(w / 2, d / 2, w, d), holes: [] }, plane: { o: [x, y, z], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: h, radius: 0,
});
const ringArea = (r: [number, number][]) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
let id = 100;

test("a 3D merge of two boxes of one height is an outline again: an L-shape with six corners", () => {
  const r = booleans3d("unite", [box(1, 0, 0, 20, 10, 8), box(2, 10, 0, 10, 20, 8)], () => id++);
  assert.ok(Array.isArray(r));
  const [p] = asProfiles(r[0] as MeshShape, () => id++)!;
  assert.ok(p, "converted");
  assert.equal(p.profile.outer.length, 6);
  assert.ok(Math.abs(ringArea(p.profile.outer) - 300) < 1e-6);
  assert.ok(Math.abs(p.thickness - 8) < 1e-6);
  assert.deepEqual(p.plane.n, [0, 0, 1]);
});

test("a cut through a box keeps the hole", () => {
  const r = booleans3d("minus", [box(1, 0, 0, 30, 30, 10), box(2, 10, 10, 10, 10, 10)], () => id++) as MeshShape[];
  const [p] = asProfiles(r[0], () => id++)!;
  assert.equal(p.profile.holes.length, 1);
  assert.ok(Math.abs(ringArea(p.profile.outer) - ringArea(p.profile.holes[0]) - 800) < 1e-6);
});

test("boxes of different heights stay a solid", () => {
  const r = booleans3d("unite", [box(1, 0, 0, 20, 10, 8), box(2, 10, 0, 10, 20, 15)], () => id++) as MeshShape[];
  assert.equal(asProfiles(r[0], () => id++), null);
});

test("two blocks left touching only at corners become two shapes, the first keeping the id", () => {
  // two overlapping boxes, the overlap taken out (Exclude): two L-shapes meeting at two corners
  const r = booleans3d("exclude", [box(1, 0, 0, 20, 20, 8), box(2, 10, 10, 20, 20, 8)], () => id++) as MeshShape[];
  const ps = r.flatMap((m) => asProfiles(m, () => id++) ?? []);
  assert.equal(ps.length, 2);
  assert.equal(ps[0].id, r[0].id);
  ps.forEach((p) => { assert.equal(p.profile.outer.length, 6); assert.ok(Math.abs(ringArea(p.profile.outer) - 300) < 1e-6); });
});
