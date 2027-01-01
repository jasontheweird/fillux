import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing, type V2 } from "../src/model/geom";
import { edgeForDrag, edgeShift, moveEdge } from "../editor/edge-move";

const round = (r: V2[] | null) => r?.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
const angles = (r: V2[]) => r.map((p, i) => {
  const a = r[(i + r.length - 1) % r.length], b = r[(i + 1) % r.length];
  const u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]];
  return Math.round((Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]))) * 180) / Math.PI);
});

test("edge move: dragging a rectangle's corner sideways moves its side edge, both points together", () => {
  const r = rectRing(0, 0, 20, 10);                       // corners from (-10,-5)
  const i = r.findIndex(([x, y]) => x === 10 && y === 5);
  const d: V2 = [6, 0.5];                                 // mostly to the right
  const j = edgeForDrag(r, i, d), out = moveEdge(r, j, edgeShift(r, j, d))!;
  assert.deepEqual(out.filter(([x]) => x > 0).map(([x]) => Math.round(x)), [16, 16], "the right edge moved 6, both its points");
  assert.ok(out.every(([x, y]) => (x === -10 || Math.round(x) === 16) && Math.abs(y) === 5), "still a rectangle");
});

test("edge move: dragging the same corner up moves the top or bottom edge instead", () => {
  const r = rectRing(0, 0, 20, 10), i = r.findIndex(([x, y]) => x === 10 && y === 5);
  const d: V2 = [0.5, 4];
  const j = edgeForDrag(r, i, d), out = moveEdge(r, j, edgeShift(r, j, d))!;
  assert.deepEqual(round(out)!.map(([, y]) => Math.abs(y)).sort(), [5, 5, 9, 9]);
});

test("edge move: a trapezoid keeps every angle", () => {
  const r: V2[] = [[0, 0], [40, 0], [30, 20], [10, 20]];
  const out = moveEdge(r, 2, -5)!;                        // the top edge, outward
  assert.deepEqual(angles(out), angles(r));
});

test("edge move: moving an edge through the shape is refused", () => {
  const r: V2[] = [[0, 0], [40, 0], [20, 20]];
  assert.equal(moveEdge(r, 0, 60), null);
});
