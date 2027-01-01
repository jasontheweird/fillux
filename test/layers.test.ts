import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing } from "../src/model/geom";
import { makeClip } from "../editor/clips";
import { groupSelection } from "../editor/groups";
import { arrangeShapes, dropLayer, layerName } from "../editor/layers";
import type { Doc, ProfileShape } from "../editor/model";

const sq = (id: number, thickness = 0): ProfileShape => ({ id, kind: "profile", profile: { outer: rectRing(0, 0, 10, 10), holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness, radius: 0 });
const ids = (ss: { id: number }[]) => ss.map((s) => s.id);
const five = [1, 2, 3, 4, 5].map((i) => sq(i));

test("bring to front and send to back keep the others' order", () => {
  assert.deepEqual(ids(arrangeShapes(five, new Set([2, 4]), "front")), [1, 3, 5, 2, 4]);
  assert.deepEqual(ids(arrangeShapes(five, new Set([2, 4]), "back")), [2, 4, 1, 3, 5]);
});

test("one step forward or backward passes one unselected neighbour", () => {
  assert.deepEqual(ids(arrangeShapes(five, new Set([2]), "forward")), [1, 3, 2, 4, 5]);
  assert.deepEqual(ids(arrangeShapes(five, new Set([4, 5]), "forward")), [1, 2, 3, 4, 5]);   // already on top
  assert.deepEqual(ids(arrangeShapes(five, new Set([3, 4]), "backward")), [1, 3, 4, 2, 5]);
});

test("a dropped layer goes just above or below the row, in that row's group", () => {
  const d: Doc = { shapes: five, nextId: 9 }, at = (w: number, t: number, where: "above" | "below") => ids(dropLayer(d, { shape: w }, { shape: t }, where).shapes);
  assert.deepEqual(at(1, 4, "above"), [2, 3, 4, 1, 5]);
  assert.deepEqual(at(5, 2, "below"), [1, 5, 2, 3, 4]);
  assert.equal(dropLayer(d, { shape: 1 }, { shape: 1 }, "above"), d);
});

// a rectangle dragged under a Clip Group fell into it, and the group could not be moved as one layer.
test("a group moves as one layer; a layer goes below a whole group without joining it, or into it on purpose", () => {
  const d = makeClip({ shapes: five, nextId: 9 }, new Set([2, 3])) as Doc, g = d.groups![0].id, group = (x: Doc, id: number) => x.shapes.find((s) => s.id === id)!.group;
  const under = dropLayer(d, { shape: 5 }, { group: g }, "below");
  assert.deepEqual(ids(under.shapes), [1, 5, 2, 3, 4]); assert.equal(group(under, 5), undefined);
  const inside = dropLayer(d, { shape: 5 }, { group: g }, "inside");
  assert.deepEqual(ids(inside.shapes), [1, 2, 3, 5, 4]); assert.equal(group(inside, 5), g);
  const up = dropLayer(d, { group: g }, { shape: 5 }, "above");
  assert.deepEqual(ids(up.shapes), [1, 4, 5, 2, 3]); assert.deepEqual([group(up, 2), group(up, 3), up.groups![0].clip], [g, g, 3]);
  assert.equal(dropLayer(d, { group: g }, { shape: 2 }, "above"), d);              // into itself
  const out = dropLayer(inside, { shape: 5 }, { shape: 1 }, "below");
  assert.deepEqual(ids(out.shapes), [5, 1, 2, 3, 4]); assert.equal(group(out, 5), undefined);
});

test("a group dropped in another becomes part of it; a group left empty goes", () => {
  const a = groupSelection({ shapes: five, nextId: 9 }, new Set([1, 2])), b = groupSelection(a, new Set([4, 5])), [g, h] = b.groups!.map((x) => x.id);
  const nested = dropLayer(b, { group: g }, { group: h }, "inside");
  assert.equal(nested.groups!.find((x) => x.id === g)!.parent, h);
  assert.equal(dropLayer(nested, { group: h }, { group: g }, "inside"), nested);
  const one = dropLayer(dropLayer(a, { shape: 1 }, { shape: 5 }, "above"), { shape: 2 }, { shape: 5 }, "above");
  assert.deepEqual(one.groups, []);
});

test("layer names", () => {
  assert.equal(layerName(sq(3)), "Rectangle 3");
  assert.equal(layerName(sq(4, 20)), "Box 4");
  assert.equal(layerName({ ...sq(5), name: "Roof" }), "Roof");
  const ell = { ...sq(6, 5), profile: { outer: Array.from({ length: 48 }, (_, i) => [Math.cos(i / 7.6), Math.sin(i / 7.6)] as [number, number]), holes: [] } };
  assert.equal(layerName(ell), "Cylinder 6");
  const l = { ...sq(7, 5), profile: { outer: [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]] as [number, number][], holes: [] } };
  assert.equal(layerName(l), "Block 7");
});
