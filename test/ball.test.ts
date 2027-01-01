import { test } from "node:test";
import assert from "node:assert/strict";
import { ellipseRing } from "../src/model/geom";
import { proj, Cam } from "../src/core/iso";
import { drawMeshes } from "../src/model/hlr";
import { boundsOf } from "../editor/align";
import { ballHeight } from "../editor/ball";
import { meshOf, type ProfileShape } from "../editor/model";
import { layerName } from "../editor/layers";
import { isFlatSet } from "../editor/booleans";

const disc: ProfileShape = { id: 3, kind: "profile", profile: { outer: ellipseRing(10, 10, 10, 10), holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 0, radius: 0 };
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test("a circle made a ball is a sphere resting on its plane", () => {
  const ball: ProfileShape = { ...disc, ball: true, thickness: ballHeight(disc) };
  const b = boundsOf(ball);
  near(b.min[2], 0); near(b.max[2], 20); near(b.min[0], 0, 0.05); near(b.max[0], 20, 0.05);
  assert.equal(layerName(ball), "Ball 3");
});

test("drawn in the slope view, a ball is only its outline: no lines across it", () => {
  const ball: ProfileShape = { ...disc, ball: true, thickness: 20 };
  const C = Cam(45, Math.tan((29 * Math.PI) / 180), 1), [d] = drawMeshes(proj(C), C, [meshOf(ball)]);
  const segs = d.lines.split("M").filter(Boolean).length;
  assert.ok(segs > 10 && segs < 400, `segments ${segs}`);
  // every drawn point lies on the outline's ring of the projected sphere: none near the middle
  const pts = [...d.lines.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const r = pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy)), min = Math.min(...r), max = Math.max(...r);
  assert.ok(min > max * 0.6, `inner point at ${min} of ${max}`);
});

test("balls are not flat outlines for the 2D tools", () => {
  assert.equal(isFlatSet([{ ...disc, ball: true, thickness: 20 }, { ...disc, id: 4, ball: true, thickness: 20 }]), false);
});
