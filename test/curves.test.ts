import { test } from "node:test";
import assert from "node:assert/strict";
import type { V2 } from "../src/model/geom";
import { anchorsFromRing, catmullToBezier, convertAnchor, cubicAt, curvedSegments, deleteAnchor, ellipsePath, flatten, ringToSvg, segment, setHandle, type PathRing } from "../editor/bezier";
import { areaOf, boolean, nearest, regions, splitAt, strokeOutline } from "../editor/path-ops";
import { syncProfile, type ProfileShape } from "../editor/model";
import { checkDoc } from "../editor/doc-check";
import { meshOf } from "../editor/model";
import { isFlat } from "../src/model/fill";

const circle = (cx: number, cy: number, r: number) => ({ outer: ellipsePath(cx, cy, r, r), holes: [] as PathRing[] });
const floor = { o: [0, 0, 0] as [number, number, number], u: [1, 0, 0] as [number, number, number], v: [0, 1, 0] as [number, number, number], n: [0, 0, 1] as [number, number, number] };
const shape = (path: ProfileShape["path"], extra: Partial<ProfileShape> = {}): ProfileShape =>
  syncProfile({ id: 1, kind: "profile", profile: { outer: [], holes: [] }, plane: floor, thickness: 0, radius: 0, path, ...extra });

test("flatten keeps every point of a 4-anchor circle within tolerance of the true radius", () => {
  const pts = flatten(ellipsePath(0, 0, 50, 50), 0.05);
  assert.ok(pts.length > 16);
  for (const [x, y] of pts) assert.ok(Math.abs(Math.hypot(x, y) - 50) < 0.2, `${Math.hypot(x, y)}`);
});

test("straight segments flatten to their end points only", () => {
  assert.equal(flatten(anchorsFromRing([[0, 0], [10, 0], [10, 10], [0, 10]])).length, 4);
});

test("a smooth handle keeps its partner's length; a symmetric one mirrors; Alt breaks it to a corner", () => {
  const a = { p: [0, 0] as V2, in: [-3, 0] as V2, out: [6, 0] as V2, kind: "smooth" as const };
  assert.deepEqual(setHandle(a, "out", [0, 4]).in, [-0, -3]);
  const s = setHandle({ ...a, kind: "symmetric" }, "out", [0, 4]);
  assert.deepEqual(s.in, [-0, -4]);
  const b = setHandle(a, "out", [0, 4], true);
  assert.equal(b.kind, "corner");
  assert.deepEqual(b.in, [-3, 0]);
});

test("convert: a corner gets handles along its neighbours, a curve point becomes a corner", () => {
  const r = anchorsFromRing([[0, 0], [10, 0], [10, 10], [0, 10]]);
  const c = convertAnchor(r, 1);
  assert.equal(c.anchors[1].kind, "symmetric");
  assert.ok(c.anchors[1].out && c.anchors[1].in);
  assert.equal(convertAnchor(c, 1).anchors[1].kind, "corner");
});

test("deleting below 3 anchors of a closed ring is refused", () => {
  const r = anchorsFromRing([[0, 0], [10, 0], [0, 10]]);
  assert.equal(deleteAnchor(r, 0), null);
});

test("the Curvature tool's curve passes through every point, and a corner point stays sharp", () => {
  const pts = [{ p: [0, 0] as V2 }, { p: [20, 15] as V2 }, { p: [40, 0] as V2, corner: true }, { p: [60, 15] as V2 }];
  const r = catmullToBezier(pts, false);
  r.anchors.forEach((a, i) => assert.deepEqual(a.p, pts[i].p));
  assert.equal(r.anchors[2].kind, "corner");
  assert.ok(!r.anchors[2].in && !r.anchors[2].out);
  assert.ok(r.anchors[1].in && r.anchors[1].out);
});

test("unite of two circles stays a Bézier path (no explosion into points) and is one shape", () => {
  const u = boolean("unite", [circle(0, 0, 10), circle(12, 0, 10)]);
  assert.equal(u.length, 1);
  assert.ok(u[0].outer.anchors.length <= 10, `${u[0].outer.anchors.length} anchors`);
  assert.ok(curvedSegments(u[0].outer) >= 6);
});

test("minus front cuts a hole that the result keeps as a hole", () => {
  const m = boolean("minus", [circle(0, 0, 20), circle(0, 0, 8)]);
  assert.equal(m.length, 1);
  assert.equal(m[0].holes.length, 1);
  assert.ok(Math.abs(areaOf(m[0]) - Math.PI * (400 - 64)) < 3);
});

test("Shape Builder regions of two overlapping circles: left, lens, right", () => {
  const rs = regions([circle(0, 0, 10), circle(12, 0, 10)]);
  assert.deepEqual(rs.map((r) => r.mask).sort(), [1, 2, 3]);
  assert.ok(rs.every((r) => curvedSegments(r.shapes[0].outer) >= 2));
});

test("adding an anchor on a curve does not change the shape", () => {
  const r = ellipsePath(0, 0, 30, 30), hit = nearest(r, [30, 1])!;
  const s = splitAt(r, hit.index, 0.5);
  assert.equal(s.anchors.length, 5);
  const area = (q: PathRing) => areaOf({ outer: q, holes: [] });
  assert.ok(Math.abs(area(s) - area(r)) < 1e-3);
});

test("a stroke's outline is as wide as the stroke, with round caps", () => {
  const line = anchorsFromRing([[0, 0], [80, 0]], false);
  const o = strokeOutline(line, 10);
  assert.equal(o.length, 1);
  assert.ok(Math.abs(areaOf(o[0]) - (800 + Math.PI * 25)) < 8, `${areaOf(o[0])}`);
});

test("syncProfile: a path drives the polyline; an open path becomes its stroke's outline", () => {
  const c = shape(circle(0, 0, 20));
  assert.ok(c.profile.outer.length > 16);
  const open = shape({ outer: anchorsFromRing([[0, 0], [80, 0]], false), holes: [] }, { stroke: { width: 10, fill: "#FF6D00" } });
  const ys = open.profile.outer.map((p) => p[1]);
  assert.ok(Math.abs(Math.max(...ys) - 5) < 0.3 && Math.abs(Math.min(...ys) + 5) < 0.3);
});

test("a pen circle with thickness becomes a round solid; flat it is one flat face pair", () => {
  const flat = shape(circle(0, 0, 20));
  assert.ok(isFlat(meshOf(flat)));
  const solid = meshOf({ ...flat, thickness: 15 });
  assert.ok(!isFlat(solid) && solid.faces.length > 10);
});

test("doc-check accepts a pen path and refuses an open path without stroke or a stroke that is not a colour", () => {
  const ok = shape(circle(0, 0, 20));
  assert.deepEqual(checkDoc({ shapes: [ok], nextId: 2 }), []);
  const open = { ...ok, path: { outer: anchorsFromRing([[0, 0], [10, 0]], false), holes: [] } };
  assert.ok(checkDoc({ shapes: [open], nextId: 2 }).some((m) => m.includes("needs a stroke")));
  assert.ok(checkDoc({ shapes: [{ ...open, stroke: { width: 6, fill: "blue" } }], nextId: 2 }).some((m) => m.includes("#RRGGBB")));
  assert.ok(!checkDoc({ shapes: [{ ...open, stroke: { width: 6, fill: "#123456" } }], nextId: 2 }).some((m) => m.includes("#RRGGBB")));
});

test("SVG export of a path writes real curves", () => {
  const d = ringToSvg(ellipsePath(0, 0, 10, 10));
  assert.equal((d.match(/C/g) ?? []).length, 4);
  assert.ok(d.endsWith("Z"));
  const [p0, , , p3] = segment(ellipsePath(0, 0, 10, 10).anchors[0], ellipsePath(0, 0, 10, 10).anchors[1]);
  assert.deepEqual(cubicAt([p0, p0, p3, p3], 1), p3);
});

test("Outline Stroke: an open stroked path becomes a closed shape with the same area and no stroke", async () => {
  const { outlineStroke, withStrokeWidth } = await import("../editor/path-shape");
  const open = shape({ outer: anchorsFromRing([[0, 0], [80, 0]], false), holes: [] }, { stroke: { width: 10, fill: "#FF6D00" }, fill: "#FF6D00" });
  const [o] = outlineStroke(open, () => 99);
  assert.equal(o.path!.outer.closed, true);
  assert.ok(!o.stroke);
  assert.ok(Math.abs(areaOf(o.path!) - areaOf(strokeOutline(open.path!.outer, 10)[0])) < 1e-6);
  assert.equal(withStrokeWidth(open, 100).stroke!.width, 40, "capped");
});

test("Pathfinder 2D keeps curves: two pen circles united, then thickened, give one round solid", async () => {
  const { booleans2d } = await import("../editor/booleans");
  const a = shape(circle(0, 0, 10)), b = { ...shape(circle(12, 0, 10)), id: 2 };
  const r = booleans2d("unite", [a, b], () => 10);
  assert.ok(Array.isArray(r) && r.length === 1);
  const u = r[0] as ProfileShape;
  assert.ok(u.path && curvedSegments(u.path.outer) >= 6, "editable curves kept");
  const solid = meshOf({ ...u, thickness: 8 });
  assert.ok(solid.faces.length > 20, "a round solid, not a box");
});

test("Divide cuts two overlapping circles into 3 curved pieces", async () => {
  const { booleans2d } = await import("../editor/booleans");
  const r = booleans2d("divide", [shape(circle(0, 0, 10)), { ...shape(circle(12, 0, 10)), id: 2 }], (() => { let i = 10; return () => i++; })());
  assert.ok(Array.isArray(r) && r.length === 3);
  assert.ok((r as ProfileShape[]).every((s) => s.path && curvedSegments(s.path.outer) >= 2));
});

test("Shape Builder on curves: merging the lens with the left piece keeps Bézier segments", async () => {
  const { builderRegions, builderApply } = await import("../editor/shape-builder");
  const b = builderRegions([shape(circle(0, 0, 10)), { ...shape(circle(12, 0, 10)), id: 2 }]);
  assert.ok(typeof b !== "string");
  if (typeof b === "string") return;
  const left = b.regions.findIndex((r) => r.owners.length === 1 && r.owners[0] === 1), lens = b.regions.findIndex((r) => r.owners.length === 2);
  let id = 50;
  const out = builderApply(b, [left, lens], "merge", () => id++);
  assert.deepEqual(out.removed.sort(), [1, 2]);
  assert.ok(out.added.length >= 2);
  assert.ok(out.added.every((s) => s.path && curvedSegments(s.path.outer) >= 2));
});

test("SVG path data keeps its curves: C stays cubic, an arc circle becomes 4 cubics, a ring nests as a hole", async () => {
  const { parsePathRings, nestRings } = await import("../editor/svg-import");
  const heart = parsePathRings("M10 30 C10 10 40 10 40 30 C40 10 70 10 70 30 L40 60 Z")[0];
  assert.equal(heart.closed, true);
  assert.equal(curvedSegments(heart), 2);
  const ring = parsePathRings("M0 50 A50 50 0 1 0 100 50 A50 50 0 1 0 0 50 Z M30 50 A20 20 0 1 0 70 50 A20 20 0 1 0 30 50 Z");
  const nested = nestRings(ring);
  assert.equal(nested.length, 1);
  assert.equal(nested[0].holes.length, 1);
  assert.ok(curvedSegments(nested[0].outer) >= 4);
  for (const [x, y] of flatten(nested[0].outer)) assert.ok(Math.abs(Math.hypot(x - 50, y - 50) - 50) < 0.5);
});

test("the export writes a flat pen shape as real curves (C commands), a thickened one as faces", async () => {
  const { filledSvg } = await import("../editor/filled-svg");
  const front = { o: [0, 0, 0] as [number, number, number], u: [1, 0, 0] as [number, number, number], v: [0, 0, 1] as [number, number, number], n: [0, -1, 0] as [number, number, number] };
  const flat = { ...shape(circle(0, 0, 20)), plane: front, fill: "#4089ED" };
  const svg = filledSvg({ shapes: [flat], nextId: 2 }, "t");
  const body = svg.split("</metadata>")[1];
  assert.equal((body.match(/C/g) ?? []).length >= 4, true, "curves in the drawing");
  assert.ok(body.includes('fill="#4089ED"'));
  const solid = filledSvg({ shapes: [{ ...flat, thickness: 10 }], nextId: 2 }, "t").split("</metadata>")[1];
  assert.ok(!/C/.test(solid.replace(/id="[^"]*"/g, "")), "a solid is drawn as faces");
});
