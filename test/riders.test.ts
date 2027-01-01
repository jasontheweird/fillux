import { test } from "node:test";
import assert from "node:assert/strict";
import { makeClip } from "../editor/clips";
import { addCopies } from "../editor/groups";
import { attach, facePlane, layOnFace, LIFT } from "../editor/isolate";
import { meshOf, type Doc, type ProfileShape } from "../editor/model";
import { carry, ridersOn, ridersUp } from "../editor/riders";
import { meshPoints, type V3 } from "../src/model/geom";

// a masked picture put on a flat circle in isolation; the circle made a coin: the picture stayed at the bottom.
const UP: V3 = [0, 0, 1], TOWARD: V3 = [0.6, 0.6, 0.5];
const sq = (id: number, z: number, o: Partial<ProfileShape> = {}): ProfileShape => ({ id, kind: "profile", radius: 0, thickness: 0, profile: { outer: [[0, 0], [50, 0], [50, 50], [0, 50]], holes: [] }, plane: { o: [0, 0, z], u: [1, 0, 0], v: [0, 1, 0], n: UP }, ...o });
const z = (d: { shapes: Doc["shapes"] }, id: number) => (d.shapes.find((s) => s.id === id) as ProfileShape).plane.o[2];
/** A host 1 with a picture 2 masked by 3 laid on its upper lid. */
const decorated = (thickness: number): Doc => {
  const host = sq(1, 0, { thickness }), on = makeClip({ shapes: [host, sq(2, thickness + LIFT), sq(3, thickness + LIFT)], nextId: 20 }, new Set([2, 3])) as Doc;
  return attach(on, 1, [2, 3], UP);
};
const raise = (d: Doc, to: number): Doc => {
  const s = d.shapes.find((q) => q.id === 1) as ProfileShape, shapes = d.shapes.map((q) => (q.id === 1 ? { ...s, thickness: to } : q));
  return { ...d, shapes: carry(shapes, ridersUp(d, s, TOWARD), s.plane.n, to - s.thickness) };
};

test("a masked picture on a flat circle goes up with the lid when the circle is given thickness, and down again", () => {
  const coin = raise(decorated(0), 30);
  assert.ok(Math.abs(z(coin, 2) - 30 - LIFT) < 1e-9); assert.ok(Math.abs(z(coin, 3) - 30 - LIFT) < 1e-9); assert.equal(z(coin, 1), 0);
  assert.ok(Math.abs(z(raise(coin, 10), 2) - 10 - LIFT) < 1e-9);
});

test("a picture left at the bottom by an older drag comes back onto the lid with the next one", () => {
  const d = decorated(0), old: Doc = { ...d, shapes: d.shapes.map((s) => (s.id === 1 ? { ...(s as ProfileShape), thickness: 30 } : s)) };
  assert.ok(Math.abs(z(raise(old, 40), 2) - 40 - LIFT) < 1e-9); assert.ok(Math.abs(z(raise(old, 40), 3) - 40 - LIFT) < 1e-9);
});

test("what lies under the object or on a side stays; a shape on the floor beside it is never a rider", () => {
  const under = attach({ shapes: [sq(1, 0), sq(2, -LIFT)], nextId: 20 }, 1, [2], [0, 0, -1]);
  assert.equal(z(raise(under, 30), 2), -LIFT);
  const side = attach({ shapes: [sq(1, 0, { thickness: 20 }), sq(2, 5, { plane: { o: [0, 0, 5], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] } })], nextId: 20 }, 1, [2], [0, -1, 0]);
  assert.equal(z(raise(side, 30), 2), 5);
  assert.deepEqual(ridersOn({ shapes: [sq(1, 0), sq(2, 0)], nextId: 20 }, 1, UP, 0), []);
});

test("a drawing on a drawing goes along, and a picture in a mask made thick still rides", () => {
  const d = decorated(0), two: Doc = { ...d, shapes: [...d.shapes, sq(5, 2 * LIFT, { on: 3, out: true })] };
  assert.ok(Math.abs(z(raise(two, 30), 5) - 30 - 2 * LIFT) < 1e-9);
  const m = makeClip({ shapes: [sq(1, 0), sq(2, 0)], nextId: 20 }, new Set([1, 2])) as Doc;
  assert.deepEqual(ridersUp(m, m.shapes[1] as ProfileShape, TOWARD).map((r) => [r.shape.id, r.lift]), [[1, 0]]);
});

// found on the way: cut and pasted, a masked picture lost its mask; on the floor beside a flat circle, it was not put on the circle
test("cut and pasted, a clip group is still masked, by the pasted mask; a group round it that is gone is left out", () => {
  const made = makeClip({ shapes: [sq(1, 0), sq(2, 0), sq(3, 0)], nextId: 20 }, new Set([2, 3])) as Doc, cut: Doc = { ...made, shapes: made.shapes.filter((s) => s.id === 1), groups: [] };
  const r = addCopies(cut, made.shapes.filter((s) => s.id !== 1), (s) => s, made);
  assert.equal(r.doc.groups!.length, 1); assert.equal(r.doc.groups![0].clip, r.ids[1]); assert.ok(r.doc.shapes.slice(1).every((s) => s.group === r.doc.groups![0].id));
  const round: Doc = { ...made, groups: [{ ...made.groups![0], parent: 99 }, { id: 99 }], shapes: made.shapes.map((s) => (s.id === 1 ? { ...s, group: 99 } : s)) };
  assert.equal(addCopies(cut, round.shapes.filter((s) => s.id !== 1), (s) => s, round).doc.groups![0].parent, undefined);
});

test("pasted on a flat circle, artwork from beside it goes to its middle; artwork on it stays where it is", () => {
  const host = sq(1, 0), face = facePlane(meshOf(host), UP)!, reading = { right: [1, 0, 0] as V3, up: [0, -1, 0] as V3, out: UP }, edge = meshPoints(meshOf(host));
  const far = sq(2, 0, { plane: { ...host.plane, o: [300, 0, 0] } }), put = layOnFace([far], face, reading, [far], edge)!(far) as ProfileShape;
  assert.ok(Math.abs(put.plane.o[0]) < 1e-6 && Math.abs(put.plane.o[1]) < 1e-6);
  const near = sq(3, 0, { plane: { ...host.plane, o: [10, 0, 0] } });
  assert.equal(layOnFace([near], face, reading, [near], edge), null);
});
