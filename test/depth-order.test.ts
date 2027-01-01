import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj, towardViewer } from "../src/core/iso";
import { depthOrder, screenOverlap } from "../src/model/depth-order";
import { extrudeProfile, type Mesh, type V3 } from "../src/model/geom";
import { layoutNotes } from "../editor/doc-layout";
import type { Doc } from "../editor/model";

const C = Cam(45, Math.tan((29 * Math.PI) / 180), 1), view = towardViewer(C), P = proj(C);
const box = (o: V3, w: number, d: number, h: number): Mesh => extrudeProfile({ outer: [[0, 0], [w, 0], [w, d], [0, d]], holes: [] }, { o, u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, h, 0);

test("small parts standing on a long base are painted after it, wherever they stand on it", () => {
  // a rail and tiles along it: the far tiles' middles are farther than the rail's middle, yet they stand on it
  const rail = box([-110, -20, 0], 220, 40, 6), tiles = [-100, -40, 20, 80].map((x) => box([x, -15, 6], 10, 30, 28));
  const ms = [rail, ...tiles], order = depthOrder(ms, view, undefined, screenOverlap(ms, P));
  assert.equal(order[0], 0, "the rail first (farthest)");
});

test("blocks beside each other go far to near; parts on one plane keep their layer order", () => {
  const a = box([0, 0, 0], 10, 10, 10), b = box([20, 0, 0], 10, 10, 10);
  const nearer = view[0] > 0 ? 1 : 0;
  assert.equal(depthOrder([a, b], view).at(-1), nearer);
  const f1 = box([0, 0, 0], 10, 10, 0), f2 = box([0, 0, 0], 10, 10, 0);
  assert.deepEqual(depthOrder([f1, f2], view), [0, 1]);
});

const slab = (id: number, o: V3, w: number, h: number, extra = {}) => ({ id, kind: "profile" as const, profile: { outer: [[0, 0], [w, 0], [w, w], [0, w]] as [number, number][], holes: [] }, plane: { o, u: [1, 0, 0] as V3, v: [0, 1, 0] as V3, n: [0, 0, 1] as V3 }, thickness: h, radius: 0, name: `S${id}`, ...extra });

test("layout notes name a part sunk into another, one on nothing, and one that moves through another", () => {
  const ok: Doc = { shapes: [slab(1, [0, 0, 0], 50, 10), slab(2, [5, 5, 10], 10, 10)], nextId: 3 };
  assert.deepEqual(layoutNotes(ok), []);
  const sunk: Doc = { shapes: [slab(1, [0, 0, 0], 50, 10), slab(2, [5, 5, 4], 10, 10)], nextId: 3 };
  assert.match(layoutNotes(sunk).join(" "), /S2 goes into S1|S1 goes into S2/);
  const floating: Doc = { shapes: [slab(1, [0, 0, 0], 50, 10), slab(2, [5, 5, 20], 10, 10)], nextId: 3 };
  assert.match(layoutNotes(floating).join(" "), /S2 rests on nothing/);
  const through: Doc = { shapes: [slab(1, [0, 0, 0], 50, 10), slab(2, [60, 5, 0], 10, 10, { anims: [{ kind: "move", duration: 500, delay: 0, stagger: 0, path: { from: [0, 0, 0], to: [-40, 0, 0] } }] })], nextId: 3 };
  assert.match(layoutNotes(through).join(" "), /S2 goes into S1 while it moves/);
});

test("flat drawings on one leaning plane keep their layer order, whichever is nearer", () => {
  const a = 0.4, u: V3 = [1, 0, 0], v: V3 = [0, Math.cos(a), Math.sin(a)], n: V3 = [0, -Math.sin(a), Math.cos(a)];
  const card = (x: number, s: number): Mesh => ({ ...extrudeProfile({ outer: [[x, x], [x + s, x], [x + s, x + s], [x, x + s]], holes: [] }, { o: [0, 0, 0], u, v, n }, 0, 0), corners: [] });
  for (const ms of [[card(0, 60), card(10, 20), card(30, 60)], [card(30, 60), card(10, 60), card(0, 20)]]) assert.deepEqual(depthOrder(ms, view, undefined, screenOverlap(ms, P)), [0, 1, 2]);
});
