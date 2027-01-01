import { test } from "node:test";
import assert from "node:assert/strict";
import { extrudeProfile, rectRing, type Mesh, type V2, type V3 } from "../src/model/geom";
import type { Projector } from "../src/core/iso";
import { drawMeshes } from "../src/model/hlr";
import { csg } from "../editor/csg";
import { camera, type Doc } from "../editor/model";
import { directTool } from "../editor/direct-tool";
import { cornerHandles, towardView } from "../editor/screen-handles";
import { cornerKey, cornerLimits, layersOf, roundedMesh } from "../editor/mesh-round";
import { meshCornerHandles, meshFaceAt, meshRoundTo, roundFace, withRadii } from "../editor/mesh-corners";

const floor = (z: number) => ({ o: [0, 0, z] as [number, number, number], u: [1, 0, 0] as [number, number, number], v: [0, 1, 0] as [number, number, number], n: [0, 0, 1] as [number, number, number] });
// a 40 cube with its top front corner (x 20..40, y 20..40, z 20..40) cut away
const cube = extrudeProfile({ outer: rectRing(20, 20, 40, 40), holes: [] }, floor(0), 40, 0);
const bite = extrudeProfile({ outer: rectRing(35, 35, 30, 30), holes: [] }, floor(20), 30, 0);
const notched: Mesh = csg("subtract", cube, bite);
const length = (d: string) => [...d.matchAll(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)].reduce((s, m) => s + Math.hypot(+m[3] - +m[1], +m[4] - +m[2]), 0);

test("a stepped solid is two layers: the whole square below, an L above", () => {
  const ls = layersOf(notched)!;
  assert.deepEqual(ls.map((l) => [l.z0, l.z1]), [[0, 20], [20, 40]]);
  assert.equal(ls[0].pieces[0].outer.length, 4);
  assert.equal(ls[1].pieces[0].outer.length, 6);
});

test("rounding one upright corner rounds it through every layer and keeps one clean solid", () => {
  const r = roundedMesh(notched, { [cornerKey(0, 0)]: 6 });
  assert.notEqual(r, notched);
  const xs = r.faces.flatMap((f) => f.outer).filter((p) => p[0] < 1 && p[1] < 1);
  assert.equal(xs.length, 0);                                               // nothing left at the sharp corner (0, 0)
  const { P, C } = camera("iso", 4, [400, 300]);
  const sharp = length(drawMeshes(P, C, [notched])[0].lines), round = length(drawMeshes(P, C, [r])[0].lines);
  assert.ok(Math.abs(round - sharp) / sharp < 0.15, `${round} vs ${sharp}`);  // no extra seam lines where the layers join
  assert.equal(roundedMesh(notched, {}), notched);
});

test("a stepped solid has a round widget on each upright corner; dragging one rounds it, Shift rounds them all", () => {
  const s = { id: 1, kind: "mesh" as const, mesh: notched, offset: [0, 0, 0] as [number, number, number] };
  const { P } = camera("iso", 4, [400, 300]);
  const hs = meshCornerHandles(s, P);
  assert.equal(hs.length, 7);                                              // the L's six above, and the square's far corner below
  const c = hs.find((h) => h.key === cornerKey(0, 0))!;
  const one = meshRoundTo(s, c, hs.map((h) => h.key), false, P, P(12, 12, 40));
  assert.ok((one.cornerRadii![cornerKey(0, 0)] ?? 0) > 0 && Object.keys(one.cornerRadii!).length === 1);
  const all = meshRoundTo(s, c, hs.map((h) => h.key), true, P, P(12, 12, 40));
  assert.equal(Object.keys(all.cornerRadii!).length, 7);
});

test("a rounded cube with a sharp bite: no slivers, every side kept, widgets only at the bite's sharp corners", () => {
  const rounded = extrudeProfile({ outer: rectRing(20, 20, 40, 40), holes: [] }, floor(0), 40, 3);
  const bitten = csg("subtract", rounded, extrudeProfile({ outer: rectRing(30, 10, 20, 20), holes: [] }, floor(20), 30, 0));
  const ls = layersOf(bitten)!;
  assert.deepEqual(ls.map((l) => l.pieces.length), [1, 1]);                // the clipper's slivers are gone
  const r = roundedMesh(bitten, { [cornerKey(20, 20)]: 5 });
  const upperSides = (m: Mesh) => m.faces.filter((f) => Math.abs(f.n[2]) < 0.1 && f.outer.some((p) => p[2] > 21)).length;
  assert.ok(upperSides(r) >= upperSides(bitten), `${upperSides(r)} vs ${upperSides(bitten)}`);
  const { P } = camera("iso", 4, [400, 300]);
  const keys = meshCornerHandles({ id: 1, kind: "mesh", mesh: bitten, offset: [0, 0, 0] }, P).map((h) => h.key).sort();
  assert.deepEqual(keys, [cornerKey(20, 0), cornerKey(20, 20), cornerKey(40, 20)].sort());
});

test("Direct Selection (A) picks a solid's corners and its widget rounds only the picked ones", () => {
  let doc: Doc = { shapes: [{ id: 1, kind: "mesh", mesh: notched, offset: [0, 0, 0] }], nextId: 2 };
  const { P } = camera("iso", 4, [400, 300]);
  const tool = directTool({ doc: () => doc, setShapes: (s) => { doc = { ...doc, shapes: s }; }, snapshot: () => {}, render: () => {}, select: () => {}, corners: (s, Q) => cornerHandles(s, Q), meshCorners: (s, Q) => meshCornerHandles(s, Q), el: () => {}, snap: () => false, grid: 10 });
  const hs = meshCornerHandles(doc.shapes[0] as never, P), a = hs.find((h) => h.key === cornerKey(0, 0))!, b = hs.find((h) => h.key === cornerKey(40, 0))!;
  const ev = (shift = false) => ({ shiftKey: shift } as PointerEvent);
  tool.down(ev(), a.at, P); tool.up();
  tool.down(ev(true), b.at, P); tool.up();                                  // Shift adds the second corner
  assert.equal(tool.points.size, 2);
  tool.down(ev(), a.widget, P); tool.move(ev(), P(12, 12, 40), P); tool.up();
  const radii = (doc.shapes[0] as { cornerRadii?: Record<string, number> }).cornerRadii!;
  assert.deepEqual(Object.keys(radii).sort(), [cornerKey(0, 0), cornerKey(40, 0)].sort());
  assert.ok(radii[cornerKey(0, 0)] > 0);
});

test("rounding along X rounds the level edges across X instead (one pair of faces, rule A3)", () => {
  const s = { id: 1, kind: "mesh" as const, mesh: notched, offset: [0, 0, 0] as [number, number, number], roundAxis: "x" as const };
  const { P } = camera("iso", 4, [400, 300]);
  const hs = meshCornerHandles(s, P);
  assert.equal(hs.length, 7);                                              // the cut corner is the same seen along any axis
  const keys = Object.fromEntries(hs.map((h) => [h.key, 5]));
  const r = roundedMesh(notched, keys, "x");
  // its edges along X are rounded: no point left at the sharp edge y = 0, z = 0 (any x); its upright edges stay sharp
  assert.equal(r.faces.flatMap((f) => f.outer).filter((p) => Math.abs(p[1]) < 1e-6 && Math.abs(p[2]) < 1e-6).length, 0);
  assert.ok(r.faces.flatMap((f) => f.outer).some((p) => Math.abs(p[0]) < 1e-6 && Math.abs(p[1]) < 1e-6 && p[2] > 4 && p[2] < 36));
});

test("hovering a solid finds its flat face; clicking one makes its corners the ones that round", () => {
  const s = { id: 1, kind: "mesh" as const, mesh: notched, offset: [0, 0, 0] as [number, number, number], cornerRadii: { [cornerKey(0, 0)]: 4 } };
  const { P, C } = camera("iso", 4, [400, 300]);
  const hit = meshFaceAt(s, P, towardView(C), P(10, 10, 40));             // on the top
  assert.deepEqual(hit?.face, { axis: 2, side: 1 });
  const side = roundFace(s, 0);
  assert.equal(side.shape.roundAxis, "x");
  assert.equal(side.shape.cornerRadii, undefined);                         // one face at a time: the old rounding comes off
  assert.equal(roundFace(s, 2).shape, s);                                  // already that face: nothing changes
});

test("a corner rounds no further than its tightest layer allows, in every layer, so the solid never parts", () => {
  // a tall block on a wide slab: the block's corner (shared with nothing) and the slab's corners; one shared corner
  const slab = extrudeProfile({ outer: rectRing(20, 20, 40, 40), holes: [] }, floor(0), 10, 0);
  const tower = extrudeProfile({ outer: rectRing(5, 5, 10, 10), holes: [] }, floor(0), 40, 0);   // x 0..10, y 0..10: shares corner (0, 0)
  const m = csg("union", slab, tower), ls = layersOf(m)!, lim = cornerLimits(ls);
  assert.ok(Math.abs(lim.get(cornerKey(0, 0))! - 5) < 1e-6, String(lim.get(cornerKey(0, 0))));   // the tower's 10-wide sides: at most 5
  const s = withRadii({ id: 1, kind: "mesh", mesh: m, offset: [0, 0, 0] }, [cornerKey(0, 0)], 50);
  assert.ok(Math.abs(s.cornerRadii![cornerKey(0, 0)] - 5) < 1e-9);
  const r = roundedMesh(m, { [cornerKey(0, 0)]: 50 });
  // in the lower layer too the arc starts 5 along x (alone it could have gone to 20): it follows the tower
  const onX = r.faces.flatMap((f) => f.outer).filter((p) => Math.abs(p[1]) < 1e-6 && p[2] < 9 && p[0] > 1e-6 && p[0] < 20).map((p) => Math.round(p[0] * 1e3) / 1e3);
  assert.equal(Math.min(...onX), 5);                                       // both layers start the arc 5 along x
});

test("Direct Selection: a press and release on no point is a click (it picks a shape or side); a box drag or a point is not", () => {
  const square = { id: 1, kind: "profile" as const, radius: 0, thickness: 20, profile: { outer: [[0, 0], [100, 0], [100, 100], [0, 100]] as V2[], holes: [] }, plane: { o: [0, 0, 0] as V3, u: [1, 0, 0] as V3, v: [0, 1, 0] as V3, n: [0, 0, 1] as V3 } };
  const doc: Doc = { shapes: [square], nextId: 2 };
  const P = ((x: number, y: number) => [x, y, 0]) as unknown as Projector;
  const tool = directTool({ doc: () => doc, setShapes: () => {}, snapshot: () => {}, render: () => {}, select: () => {}, corners: () => [], meshCorners: () => [], el: () => {}, snap: () => false, grid: 10 });
  const e = { shiftKey: false } as PointerEvent;
  tool.down(e, [50, 50], P); tool.move(e, [51, 52], P);
  assert.equal(tool.up(), true);
  tool.down(e, [50, 50], P); tool.move(e, [120, 120], P);
  assert.equal(tool.points.size, 1); assert.equal(tool.up(), false);
  tool.down(e, [0, 0], P);
  assert.equal(tool.up(), false);
});
