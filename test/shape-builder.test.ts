import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing, type Plane } from "../src/model/geom";
import { builderApply, builderRegions } from "../editor/shape-builder";
import type { ProfileShape } from "../editor/model";

const floor: Plane = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
let id = 1;
const shape = (outer: [number, number][], t = 0, o: [number, number, number] = [0, 0, 0]): ProfileShape =>
  ({ id: id++, kind: "profile", profile: { outer, holes: [] }, plane: { ...floor, o }, thickness: t, radius: 0 });
const next = () => id++;
const area = (r: [number, number][]) => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
const regionAt = (b: Exclude<ReturnType<typeof builderRegions>, string>, x: number, y: number) =>
  b.regions.findIndex((g) => { let c = false; const r = g.poly[0]; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; });

test("shape builder: two overlapping squares make three regions", () => {
  const b = builderRegions([shape(rectRing(0, 0, 20, 20)), shape(rectRing(10, 0, 20, 20))]);
  assert.ok(typeof b !== "string");
  assert.equal(b.regions.length, 3);
  assert.deepEqual(b.regions.map((g) => Math.round(area(g.poly[0]))).sort((a, c) => a - c), [200, 200, 200]);
});

test("shape builder: merging the overlap with one side leaves the other side as its own shape", () => {
  const a = shape(rectRing(0, 0, 20, 20)), c = shape(rectRing(10, 0, 20, 20));
  const b = builderRegions([a, c]);
  assert.ok(typeof b !== "string");
  const r = builderApply(b, [regionAt(b, -5, 0), regionAt(b, 5, 0)], "merge", next);
  assert.deepEqual(r.removed.sort(), [a.id, c.id].sort());
  const areas = r.added.map((s) => Math.round(area(s.profile.outer))).sort((x, y) => x - y);
  assert.deepEqual(areas, [200, 400], "merged 400 + the right side 200");
});

test("shape builder: Alt erases a region from every shape", () => {
  const a = shape(rectRing(0, 0, 20, 20)), c = shape(rectRing(10, 0, 20, 20));
  const b = builderRegions([a, c]);
  assert.ok(typeof b !== "string");
  const r = builderApply(b, [regionAt(b, 5, 0)], "erase", next);
  assert.deepEqual(r.added.map((s) => Math.round(area(s.profile.outer))).sort((x, y) => x - y), [200, 200]);
});

test("shape builder: a click on one region splits it out", () => {
  const a = shape(rectRing(0, 0, 20, 20)), c = shape(rectRing(10, 0, 20, 20));
  const b = builderRegions([a, c]);
  assert.ok(typeof b !== "string");
  const r = builderApply(b, [regionAt(b, 5, 0)], "merge", next);
  assert.deepEqual(r.added.map((s) => Math.round(area(s.profile.outer))).sort((x, y) => x - y), [200, 200, 200]);
});

test("shape builder: shapes on different planes are refused", () => {
  assert.equal(typeof builderRegions([shape(rectRing(0, 0, 20, 20)), shape(rectRing(0, 0, 20, 20), 0, [0, 0, 30])]), "string");
});

// ---------- 3D: solids cut into volume cells ----------
import { makeBuilder, builderApply3d, type Builder3 } from "../editor/shape-builder";
import type { Mesh } from "../src/model/geom";
import { meshOf } from "../editor/model";

/** Volume of a closed mesh (faces without holes, as CSG returns them), by the divergence theorem. */
const volume = (m: Mesh) => Math.abs(m.faces.reduce((s, f) => {
  const r = f.outer; let v = 0;
  for (let i = 1; i < r.length - 1; i++) { const [a, b, c] = [r[0], r[i], r[i + 1]]; v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
  return s + v;
}, 0)) / 6;
const vols = (shapes: Array<Parameters<typeof meshOf>[0]>) => shapes.map((s) => Math.round(volume(meshOf(s)))).sort((a, c) => a - c);

test("shape builder 3D: two overlapping boxes of different heights make three cells", () => {
  const b = makeBuilder([shape(rectRing(0, 0, 20, 20), 10), shape(rectRing(10, 0, 20, 20), 30)]);
  assert.ok(typeof b !== "string" && b.kind === "3d");
  assert.deepEqual((b as Builder3).cells.map((c) => Math.round(volume(c.mesh))).sort((x, y) => x - y), [2000, 2000, 10000]);
});

test("shape builder 3D: a bar through a box leaves its two ends as separate cells", () => {
  const box = shape(rectRing(0, 0, 20, 20), 20), bar = shape(rectRing(0, 0, 60, 6), 6, [0, 0, 7]);
  const b = makeBuilder([box, bar]) as Builder3;
  assert.equal(b.kind, "3d");
  assert.equal(b.cells.length, 4, "box minus bar, the shared part, and the bar's two ends");
});

test("shape builder 3D: merging the overlap into the tall box, the low box keeps the rest", () => {
  const low = shape(rectRing(0, 0, 20, 20), 10), tall = shape(rectRing(10, 0, 20, 20), 30);
  const b = makeBuilder([low, tall]) as Builder3;
  const shared = b.cells.findIndex((c) => c.owners.length === 2), tallOnly = b.cells.findIndex((c) => c.owners.length === 1 && c.owners[0] === tall.id);
  const r = builderApply3d(b, [shared, tallOnly], "merge", next);
  assert.deepEqual(r.removed.sort(), [low.id, tall.id].sort());
  // merged = shared 2000 + tall-only 10000; the low box keeps its own 2000; nothing is left of the tall box
  assert.deepEqual(vols(r.added), [2000, 12000]);
});

test("shape builder 3D: Alt erases a cell from every solid", () => {
  const low = shape(rectRing(0, 0, 20, 20), 10), tall = shape(rectRing(10, 0, 20, 20), 30);
  const b = makeBuilder([low, tall]) as Builder3;
  const shared = b.cells.findIndex((c) => c.owners.length === 2);
  const r = builderApply3d(b, [shared], "erase", next);
  assert.equal(Math.round(vols(r.added).reduce((s, v) => s + v, 0)), 2000 + 10000);
});

test("shape builder: flat shapes on one plane stay 2D; flat shapes on two planes become solids", () => {
  const b = makeBuilder([shape(rectRing(0, 0, 20, 20)), shape(rectRing(10, 0, 20, 20))]);
  assert.ok(typeof b !== "string" && b.kind === "2d");
  const two = makeBuilder([shape(rectRing(0, 0, 20, 20)), shape(rectRing(0, 0, 20, 20), 10, [0, 0, 30])]);
  assert.ok(typeof two !== "string" && two.kind === "3d", "the floor square rises to meet the raised box");
  assert.equal(typeof makeBuilder([shape(rectRing(0, 0, 20, 20)), shape(rectRing(0, 0, 20, 20), 0, [0, 0, 30])]), "string", "two flat shapes, two planes, nothing to rise to");
});

// ---------- one set of tools for 2D and 3D ----------
import { booleansAuto } from "../editor/booleans";

test("merge: a flat shape merged into a solid comes out solid, as tall as the solid", () => {
  const box = shape(rectRing(0, 0, 20, 20), 10), flat = shape(rectRing(20, 0, 20, 20));    // flat square beside the box, on the floor
  const r = booleansAuto("unite", [box, flat], next);
  assert.ok(Array.isArray(r) && r.length === 1 && r[0].kind === "mesh");
  assert.deepEqual(vols(r as Parameters<typeof meshOf>[0][]), [8000], "two 20 x 20 x 10 blocks");
});

test("merge: flat shapes on one plane stay flat and editable", () => {
  const r = booleansAuto("unite", [shape(rectRing(0, 0, 20, 20)), shape(rectRing(10, 0, 20, 20))], next);
  assert.ok(Array.isArray(r) && r[0].kind === "profile");
});

test("exclude works in 3D: what only one solid covers", () => {
  const low = shape(rectRing(0, 0, 20, 20), 10), tall = shape(rectRing(10, 0, 20, 20), 30);
  const r = booleansAuto("exclude", [low, tall], next);
  assert.ok(Array.isArray(r));
  assert.deepEqual(vols(r as Parameters<typeof meshOf>[0][]), [12000], "4000 + 12000 - 2 x 2000");
});

test("shape builder: a flat shape among solids is built in 3D", () => {
  const b = makeBuilder([shape(rectRing(0, 0, 20, 20), 10), shape(rectRing(10, 0, 20, 20))]);
  assert.ok(typeof b !== "string" && b.kind === "3d");
  assert.deepEqual((b as Builder3).cells.map((c) => Math.round(volume(c.mesh))).sort((x, y) => x - y), [2000, 2000, 2000]);
});

// ---------- line work after a cut: T-junctions ----------
import { drawMeshes } from "../src/model/hlr";
import { Cam, proj } from "../src/core/iso";

test("a notch erased from a box is drawn with its full outline and no seam across the top", () => {
  const big = shape(rectRing(0, 0, 80, 60), 20), small = shape(rectRing(0, 30, 20, 30));   // the flat shape crosses the box's back edge
  const b = makeBuilder([big, small]) as Builder3;
  const r = builderApply3d(b, [b.cells.findIndex((c) => c.owners.length === 2)], "erase", next);
  const box = r.added.map((s) => meshOf(s)).find((m) => m.faces.length > 6)!;
  const C = Cam(45, 0.99999, 1), d = drawMeshes(proj(C), C, [box])[0].lines;       // from straight above
  // segments as screen lines; from above x and y are the world's (rotated 45 degrees), so test in world terms by projecting known points
  const P = proj(C), on = (x: number, y: number) => { const [sx, sy] = P(x, y, 20); return d.split("M").filter(Boolean).some((seg) => {
    const [p, q] = seg.split("L").map((t) => t.trim().split(" ").map(Number));
    const cr = (q[0] - p[0]) * (sy - p[1]) - (q[1] - p[1]) * (sx - p[0]), L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const t = ((sx - p[0]) * (q[0] - p[0]) + (sy - p[1]) * (q[1] - p[1])) / (L * L);
    return Math.abs(cr) / L < 0.05 && t > -0.01 && t < 1.01;
  }); };
  assert.ok(on(0, 15), "the notch's inner edge (y = 15) is drawn");
  assert.ok(on(-10, 22) && on(10, 22), "both notch sides are drawn");
  assert.ok(!on(-25, 15) && !on(25, 15), "no seam across the top where the top face was split");
});
