import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing } from "../src/model/geom";
import { meshOf, type ProfileShape } from "../editor/model";
import { movePoints, pointsOf, removePoints, roundPoints } from "../editor/direct";

const sq: ProfileShape = { id: 4, kind: "profile", profile: { outer: rectRing(5, 5, 10, 10), holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 5, radius: 1 };

const r1 = (r: [number, number][]) => r.map(([x, y]) => [Math.round(x * 1e6) / 1e6 + 0, Math.round(y * 1e6) / 1e6 + 0]);
test("an edge with both ends picked moves parallel; a slanted drag does not skew it", () => {
  assert.deepEqual(r1(movePoints(sq.profile.outer, [1, 2], [3, 4])), [[0, 0], [13, 0], [13, 10], [0, 10]]);
});
test("one picked corner moves both its edges: the corner follows, the shape stays square", () => {
  assert.deepEqual(r1(movePoints(sq.profile.outer, [2], [3, 4])), [[0, 0], [13, 0], [13, 14], [0, 14]]);
});
test("all points picked: the whole outline moves", () => {
  assert.deepEqual(r1(movePoints(sq.profile.outer, [0, 1, 2, 3], [3, 4])), [[3, 4], [13, 4], [13, 14], [3, 14]]);
});
test("grid snap rounds each edge's move", () => {
  assert.deepEqual(r1(movePoints(sq.profile.outer, [1, 2], [7, 0], 5)), [[0, 0], [15, 0], [15, 10], [0, 10]]);
});

test("rounding picked corners only", () => {
  const r = roundPoints(sq, [0, 2], 3);
  assert.deepEqual(r.radii, [3, 1, 3, 1]);
  const top = meshOf(r).faces[0];
  assert.ok(top.outer.length > 4 * 1 && top.outer.length < meshOf({ ...sq, radius: 3 }).faces[0].outer.length + 1);
});

test("removing points, and the keys of one shape", () => {
  assert.equal(removePoints(sq, [0])!.profile.outer.length, 3);
  assert.equal(removePoints(sq, [0, 1]), null);
  assert.deepEqual(pointsOf(new Set(["4:1", "40:2", "4:3"]), 4), [1, 3]);
});
