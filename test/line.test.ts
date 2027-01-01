import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing, type V3 } from "../src/model/geom";
import { drawMeshes } from "../src/model/hlr";
import { boundsOf } from "../editor/align";
import { camera, isLine, meshOf, translate, type MeshShape, type ProfileShape } from "../editor/model";
import { rotateShape } from "../editor/rotate";

const line = (pts: V3[]): MeshShape => ({ id: 9, kind: "mesh", mesh: { faces: [], corners: [], wires: pts.slice(1).map((q, i) => [pts[i], q] as [V3, V3]) }, offset: [0, 0, 0] });
const box: ProfileShape = { id: 1, kind: "profile", profile: { outer: rectRing(0, 0, 20, 20), holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 20, radius: 0 };
const length = (d: string) => [...d.matchAll(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)].reduce((s, m) => s + Math.hypot(+m[3] - +m[1], +m[4] - +m[2]), 0);

test("a line is drawn whole on its own, and a solid in front of it hides the part behind", () => {
  const { P, C } = camera("iso", 4, [400, 300]);
  const l = line([[-60, 0, 10], [60, 0, 10]]);                               // through the middle of the box, at mid height
  const alone = length(drawMeshes(P, C, [meshOf(l)])[0].lines);
  const withBox = length(drawMeshes(P, C, [meshOf(box), meshOf(l)])[1].lines);
  assert.ok(alone > 0 && isLine(l) && !isLine(box));
  assert.ok(withBox < alone * 0.95, `${withBox} vs ${alone}`);              // the piece inside / behind the box is gone
});

test("a line moves, turns and sizes like a shape", () => {
  const l = line([[0, 0, 0], [10, 0, 0], [10, 10, 5]]);
  const b = boundsOf(l);
  assert.deepEqual([b.min, b.max], [[0, 0, 0], [10, 10, 5]]);
  const moved = boundsOf(translate(l, [5, 0, 0]));
  assert.deepEqual(moved.min, [5, 0, 0]);
  const turned = meshOf(rotateShape(l, 2, Math.PI / 2, [0, 0, 0])).wires![0][1];
  turned.forEach((x, i) => assert.ok(Math.abs(x - [0, 10, 0][i]) < 1e-9));
});
