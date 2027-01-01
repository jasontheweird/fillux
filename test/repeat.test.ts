import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing } from "../src/model/geom";
import { boundsOf } from "../editor/align";
import { baseMeshOf, meshOf, type ProfileShape } from "../editor/model";
import { copiesOf, defaultRepeat, repeatHandles, respace, type Repeat } from "../editor/repeat";
import { expandRepeat } from "../editor/repeat-expand";

const box = (repeat?: Repeat): ProfileShape => ({
  id: 1, kind: "profile", profile: { outer: rectRing(5, 5, 10, 10), holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 4, radius: 0, ...(repeat ? { repeat } : {}),
});
const r = (mode: Repeat["mode"], count: number, gap = 5, radius = 30): Repeat => ({ mode, count, gap, radius });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

test("a row along X: count copies, size + gap apart", () => {
  const b = boundsOf(box(r("x", 4)));
  near(b.min[0], 0); near(b.max[0], 4 * 10 + 3 * 5);
  near(b.max[1], 10); near(b.max[2], 4);
  assert.equal(meshOf(box(r("x", 4))).faces.length, 4 * baseMeshOf(box()).faces.length);
});

test("a stack goes up by its height + gap", () => {
  const b = boundsOf(box(r("z", 3, 2)));
  near(b.max[2], 3 * 4 + 2 * 2);
});

test("a circle keeps each copy at the radius from the axis", () => {
  const ps = expandRepeat(box(r("circle", 4, 0, 30)), (() => { let i = 10; return () => i++; })());
  const centres = ps.map((p) => { const b = boundsOf(p); return [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2]; });
  const axis = [5 - 30, 5];
  centres.forEach(([x, y]) => near(Math.hypot(x - axis[0], y - axis[1]), 30));
});

test("expand gives separate shapes exactly where the copies were", () => {
  let id = 50;
  const s = box(r("y", 3)), parts = expandRepeat(s, () => id++);
  assert.equal(parts.length, 3);
  assert.equal(parts[0].id, 1);
  assert.ok(parts.every((p) => !p.repeat));
  const all = parts.map(boundsOf), whole = boundsOf(s);
  near(Math.min(...all.map((b) => b.min[1])), whole.min[1]); near(Math.max(...all.map((b) => b.max[1])), whole.max[1]);
});

test("defaults and the spacing handle", () => {
  const d = defaultRepeat("x", baseMeshOf(box()), 10);
  assert.deepEqual([d.count, d.gap], [3, 10]);
  const h = repeatHandles(baseMeshOf(box()), [r("x", 3)])[0];
  near(h.at[0], 2 * 15 + 10 + 6);
  near(respace(r("x", 3), r("x", 3), 10, 10, false).gap, 5 + 10 / 2);           // the last copy moves 10: each gap grows 5
  near(respace(r("circle", 3), r("circle", 3), 12, 10, true).radius, 40);
});

test("circle + Z is a spiral staircase: each copy a turn step round and its height + gap higher", () => {
  let id = 70;
  const s: ProfileShape = { ...box(), repeats: [r("circle", 4, 0, 30), r("z", 6, 2)] };   // 4 to a turn, 6 in all
  assert.equal(copiesOf(s.repeats!), 6);
  const parts = expandRepeat(s, () => id++), bs = parts.map(boundsOf), axis = [5 - 30, 5];
  assert.equal(parts.length, 6);
  bs.forEach((b, i) => {
    near(b.min[2], (4 + 2) * i);                                              // a stack's step: height 4 + gap 2
    near(Math.hypot((b.min[0] + b.max[0]) / 2 - axis[0], (b.min[1] + b.max[1]) / 2 - axis[1]), 30);
  });
  near((bs[1].min[1] + bs[1].max[1]) / 2 - axis[1], 30);                      // a quarter turn: now on the Y side
  near((bs[4].min[0] + bs[4].max[0]) / 2, 5);                                 // a full turn later: back above the original
});

test("circle + X is a coil lying along X: copies keep their distance from its axis and march along it", () => {
  let id = 80;
  const s: ProfileShape = { ...box(), repeats: [r("x", 8, 5), r("circle", 4, 0, 20)] };
  const bs = expandRepeat(s, () => id++).map(boundsOf), axisYZ = [5, 2 + 20];   // the axis runs 20 above the original's centre
  bs.forEach((b, i) => {
    near((b.min[0] + b.max[0]) / 2, 5 + 15 * i);                               // a row's step along X: 10 + 5
    near(Math.hypot((b.min[1] + b.max[1]) / 2 - axisYZ[0], (b.min[2] + b.max[2]) / 2 - axisYZ[1]), 20);
  });
  assert.equal(repeatHandles(baseMeshOf(s), s.repeats!).length, 2);           // one for the length, one for the radius
});

test("repeats combine: a row along X then along Y is a grid, and Expand gives every cell", () => {
  const s: ProfileShape = { ...box(), repeats: [r("x", 3), r("y", 2)] };
  const b = boundsOf(s);
  near(b.max[0], 3 * 10 + 2 * 5); near(b.max[1], 2 * 10 + 5);
  let id = 90;
  const parts = expandRepeat(s, () => id++);
  assert.equal(parts.length, 6);
  const cells = new Set(parts.map((p) => { const q = boundsOf(p); return `${Math.round(q.min[0])},${Math.round(q.min[1])}`; }));
  assert.deepEqual([...cells].sort(), ["0,0", "0,15", "15,0", "15,15", "30,0", "30,15"]);
});

test("X with Y and a circle: the circle joins the first axis (a spiral), the other axis repeats it", () => {
  const s: ProfileShape = { ...box(), repeats: [r("x", 5, 5), r("circle", 4, 0, 20), r("y", 2, 10)] };
  assert.equal(copiesOf(s.repeats!), 10);
  assert.equal(meshOf(s).faces.length, 10 * baseMeshOf(box()).faces.length);
});
