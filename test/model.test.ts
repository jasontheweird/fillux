import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj } from "../src/core/iso";
import { extrudeProfile, rectRing, ellipseRing, roundRing, type Plane } from "../src/model/geom";
import { drawMeshes } from "../src/model/hlr";

const floor: Plane = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
const iso = () => { const C = Cam(45, Math.tan((29 * Math.PI) / 180), 2); return { C, P: proj(C) }; };
const segs = (d: string) => d.split("M").filter(Boolean).map((s) => s.split("L").map((p) => p.trim().split(" ").map(Number)));
const total = (d: string) => segs(d).reduce((a, [p, q]) => a + Math.hypot(q[0] - p[0], q[1] - p[1]), 0);

test("a sharp box shows its nine visible edges and nothing else", () => {
  const { C, P } = iso();
  const m = extrudeProfile({ outer: rectRing(0, 0, 40, 40), holes: [] }, floor, 30, 0);
  const [d] = drawMeshes(P, C, [m]);
  // 9 edges: lid 4, base front 2, verticals 3 (the hidden back edges are not drawn)
  const s = segs(d.lines);
  assert.equal(s.length, 9, "segments: " + s.length);
});

test("a nearer box hides the part of a farther box behind it", () => {
  const { C, P } = iso();
  const far = extrudeProfile({ outer: rectRing(0, 0, 40, 40), holes: [] }, floor, 30, 0);
  const near = extrudeProfile({ outer: rectRing(30, 30, 40, 40), holes: [] }, floor, 30, 0);
  const alone = total(drawMeshes(P, C, [far])[0].lines);
  const [farDrawn] = drawMeshes(P, C, [far, near]);
  assert.ok(total(farDrawn.lines) < alone * 0.9, "the far box lost the part behind the near one");
});

test("a rounded box draws a corner line at each visible rounded corner, and no lines across the curved steps", () => {
  const { C, P } = iso();
  const m = extrudeProfile({ outer: rectRing(0, 0, 60, 60), holes: [] }, floor, 30, 8);
  const lines = segs(drawMeshes(P, C, [m])[0].lines);
  const verticals = lines.filter(([p, q]) => Math.abs(p[0] - q[0]) < 0.01 && Math.abs(p[1] - q[1]) > 5);
  // left and right silhouettes + the near corner
  assert.equal(verticals.length, 3, "verticals: " + verticals.length);
});

test("a cylinder draws its lid, its front base run and two silhouette lines", () => {
  const { C, P } = iso();
  const m = extrudeProfile({ outer: ellipseRing(0, 0, 30, 30), holes: [] }, floor, 40, 0);
  const lines = segs(drawMeshes(P, C, [m])[0].lines);
  const verticals = lines.filter(([p, q]) => Math.abs(p[0] - q[0]) < 0.01 && Math.abs(p[1] - q[1]) > 5);
  assert.equal(verticals.length, 2, "verticals: " + verticals.length);
});

test("a hole is cut through: its inner wall shows inside the opening", () => {
  const { C, P } = iso();
  const solid = extrudeProfile({ outer: rectRing(0, 0, 80, 80), holes: [] }, floor, 20, 0);
  const holed = extrudeProfile({ outer: rectRing(0, 0, 80, 80), holes: [rectRing(0, 0, 40, 40)] }, floor, 20, 0);
  assert.ok(total(drawMeshes(P, C, [holed])[0].lines) > total(drawMeshes(P, C, [solid])[0].lines));
});

test("top and front views draw a plain outline", () => {
  const top = Cam(0, 1, 2), front = Cam(0, 0, 2);
  const m = extrudeProfile({ outer: rectRing(0, 0, 40, 20), holes: [] }, floor, 30, 0);
  assert.equal(segs(drawMeshes(proj(top), top, [m])[0].lines).length, 4);
  assert.equal(segs(drawMeshes(proj(front), front, [m])[0].lines).length, 4);
});

test("roundRing rounds sharp corners and marks one middle point per corner", () => {
  const r = roundRing(rectRing(0, 0, 40, 40), 5);
  assert.equal(r.mids.length, 4);
  assert.ok(r.ring.length > 4);
});
