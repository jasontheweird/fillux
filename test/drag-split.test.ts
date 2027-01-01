import { test } from "node:test";
import assert from "node:assert/strict";
import type { V2 } from "../src/model/geom";
import { splitDrag } from "../editor/drag-split";

// an isometric-like screen: u runs right-down, v left-down, the normal straight up (screen y grows downward)
const c30 = Math.cos(Math.PI / 6), s30 = 0.5;
const U: V2 = [c30, s30], V: V2 = [-c30, s30], N: V2 = [0, -1];
const near = (a: number[], b: number[]) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-6, `${a} vs ${b}`));

test("a drag along one way moves only that way", () => {
  near(splitDrag([U[0] * 10, U[1] * 10], [U, V, N]), [10, 0, 0]);
  near(splitDrag([0, -7], [U, V, N]), [0, 0, 7]);
});

test("a drag between two ways moves both at once", () => {
  const d: V2 = [U[0] * 4 - N[0] * 6, U[1] * 4 - N[1] * 6];                   // right and down: along u and lowered
  near(splitDrag(d, [U, V, N]), [4, 0, -6]);
  const up: V2 = [-V[0] * 3 + N[0] * 5, -V[1] * 3 + N[1] * 5];                 // up and to the right: back along v and raised
  near(splitDrag(up, [U, V, N]), [0, -3, 5]);
});

test("a one-way normal never lowers a flat shape: dragging down stays in the plane", () => {
  const c = splitDrag([0, 9], [U, V, N], [false, false, true]);
  assert.equal(c[2], 0);
  near([c[0] * U[0] + c[1] * V[0], c[0] * U[1] + c[1] * V[1]], [0, 9]);
});

test("a way seen end-on is left out", () => {
  near(splitDrag([5, 0], [[1, 0], [0, 1], [0, 0]]), [5, 0, 0]);
});
