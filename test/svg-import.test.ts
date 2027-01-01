import { test } from "node:test";
import assert from "node:assert/strict";
import { area } from "../src/model/geom";
import { applyMat, parsePath, parseTransform, profilesOf, shapePath } from "../editor/svg-import";
import { placeOutlines } from "../editor/svg-drop";
import { drawingPlane } from "../editor/model";

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test("path data: absolute and relative lines, H/V, and a closed outline per subpath", () => {
  const rings = parsePath("M0 0H10V10H0Z m20 0 l10 0 0 10 -10 0z");
  assert.equal(rings.length, 2);
  assert.deepEqual(rings[0], [[0, 0], [10, 0], [10, 10], [0, 10]]);
  assert.deepEqual(rings[1], [[20, 0], [30, 0], [30, 10], [20, 10]]);
});

test("curves and arcs come out as short steps that stay on them", () => {
  const [circle] = parsePath(shapePath("circle", (n) => ({ cx: 5, cy: 5, r: 5 } as Record<string, number>)[n] ?? 0)!);
  for (const p of circle) near(Math.hypot(p[0] - 5, p[1] - 5), 5, 1e-6);
  near(Math.abs(area(circle)), Math.PI * 25, 0.6);
  const [bez] = parsePath("M0 0C0 10 10 10 10 0Z");
  assert.ok(bez.length > 10 && Math.max(...bez.map((p) => p[1])) > 7);
});

test("transforms: translate, scale and rotate, left to right", () => {
  const m = parseTransform("translate(10 0) scale(2) rotate(90)");
  const p = applyMat(m, [1, 0]);
  near(p[0], 10); near(p[1], 2);
});

test("an outline inside another is its hole; one inside that is filled again", () => {
  const ps = profilesOf([...parsePath("M0 0H30V30H0Z"), ...parsePath("M5 5H25V25H5Z"), ...parsePath("M10 10H20V20H10Z")]);
  assert.equal(ps.length, 2);
  assert.equal(ps.find((p) => p.holes.length === 1)!.outer.length, 4);
});

test("placed on the floor: centred where dropped, the longer side 100, upright (the file's y runs down)", () => {
  const ps = profilesOf(parsePath("M0 0H20V10H0Z"));
  const [s] = placeOutlines(ps, drawingPlane("iso"), [50, 50], () => 1);
  const pts = s.profile.outer.map((q) => [q[0] + s.plane.o[0], q[1] + s.plane.o[1]]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  near(Math.max(...xs) - Math.min(...xs), 100); near(Math.max(...ys) - Math.min(...ys), 50);
  near((Math.max(...xs) + Math.min(...xs)) / 2, 50); near((Math.max(...ys) + Math.min(...ys)) / 2, 50);
  assert.equal(s.thickness, 0);
});
