import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj } from "../src/core/iso";
import { ellipseRing, rectRing, type Plane } from "../src/model/geom";
import { drawMeshes } from "../src/model/hlr";
import { booleans2d, booleans3d } from "../editor/booleans";
import { meshOf, type ProfileShape } from "../editor/model";

const floor: Plane = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
let id = 1;
const shape = (outer: [number, number][], t = 0, o: [number, number, number] = [0, 0, 0]): ProfileShape =>
  ({ id: id++, kind: "profile", profile: { outer, holes: [] }, plane: { ...floor, o }, thickness: t, radius: 0 });
const next = () => id++;
const iso = () => { const C = Cam(45, Math.tan((29 * Math.PI) / 180), 2); return { C, P: proj(C) }; };

test("2D merge: two overlapping rectangles become one outline", () => {
  const r = booleans2d("unite", [shape(rectRing(0, 0, 40, 20)), shape(rectRing(10, 10, 20, 40))], next);
  assert.ok(Array.isArray(r) && r.length === 1);
  assert.equal((r as ProfileShape[])[0].profile.outer.length, 6, "an L: the two share a side");
});

test("2D cut: a circle inside a rectangle becomes a hole", () => {
  const r = booleans2d("minus", [shape(rectRing(0, 0, 80, 80)), shape(ellipseRing(0, 0, 15, 15))], next) as ProfileShape[];
  assert.equal(r.length, 1);
  assert.equal(r[0].profile.holes.length, 1);
});

test("2D refuses shapes on different planes and says why", () => {
  const r = booleans2d("unite", [shape(rectRing(0, 0, 40, 20)), shape(rectRing(0, 0, 40, 20), 0, [0, 0, 30])], next);
  assert.equal(typeof r, "string");
});

test("3D merge of two boxes in a row draws exactly like one long box: no seam where they met", () => {
  const { C, P } = iso();
  const total = (d: string) => d.split("M").filter(Boolean).reduce((s, sub) => {
    const [a, b] = sub.split("L").map((q) => q.trim().split(" ").map(Number)); return s + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }, 0);
  const r = booleans3d("unite", [shape(rectRing(20, 0, 40, 40), 30), shape(rectRing(50, 0, 40, 40), 30)], next);
  assert.ok(Array.isArray(r));
  const merged = total(drawMeshes(P, C, [meshOf(r[0])])[0].lines);
  const single = total(drawMeshes(P, C, [meshOf(shape(rectRing(35, 0, 70, 40), 30))])[0].lines);
  assert.ok(Math.abs(merged - single) / single < 0.01, `merged ${merged.toFixed(1)} vs one box ${single.toFixed(1)}`);
});

test("3D cut: a cylinder cut out of a slab leaves the slab with an opening", () => {
  const { C, P } = iso();
  const slab = shape(rectRing(0, 0, 100, 100), 20), cyl = shape(ellipseRing(0, 0, 20, 20), 60, [0, 0, -20]);
  const r = booleans3d("minus", [slab, cyl], next);
  assert.ok(Array.isArray(r));
  const plain = drawMeshes(P, C, [meshOf(slab)])[0].lines.length, cut = drawMeshes(P, C, [meshOf(r[0])])[0].lines.length;
  assert.ok(cut > plain, "the opening adds lines");
});

test("3D merge turns a flat shape into a solid as tall as the others", () => {
  const r = booleans3d("unite", [shape(rectRing(0, 0, 40, 40)), shape(rectRing(10, 0, 40, 40), 10)], next);
  assert.ok(Array.isArray(r) && r[0].kind === "mesh");
});
test("3D merge refuses flat shapes with no solid to take a height from", () => {
  assert.equal(typeof booleans3d("unite", [shape(rectRing(0, 0, 40, 40)), shape(rectRing(10, 0, 40, 40), 0, [0, 0, 20])], next), "string");
});
