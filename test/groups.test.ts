import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing } from "../src/model/geom";
import { ANIM_DEFAULTS, type Motion } from "../src/scene/choreo";
import { frameOf, posedAt, reachOf, rigOf } from "../src/scene/rig";
import { zoomFrame } from "../editor/camera-view";
import { sceneOf } from "../editor/exports";
import { addCopies, chainOf, clickSet, groupSelection, membersOf, selectedGroup, ungroupSelection } from "../editor/groups";
import type { Doc, ProfileShape } from "../editor/model";

const sq = (id: number, x: number, extra: Partial<ProfileShape> = {}): ProfileShape => ({ id, kind: "profile", profile: { outer: rectRing(5, 5, 10, 10), holes: [] }, plane: { o: [x, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 2, radius: 0, ...extra });
const doc3: Doc = { shapes: [sq(1, 0), sq(2, 40), sq(3, 80)], nextId: 4 };
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const midX = (m: { faces: Array<{ outer: number[][] }> }) => { const xs = m.faces.flatMap((f) => f.outer.map((p) => p[0])); return (Math.min(...xs) + Math.max(...xs)) / 2; };

test("Cmd+G groups the selection, nests a group selected whole, and a click selects the whole outermost group", () => {
  const g1 = groupSelection(doc3, new Set([1, 2]));
  assert.deepEqual(g1.groups, [{ id: 4 }]);
  assert.deepEqual(membersOf(g1, 4), [1, 2]);
  assert.deepEqual([...clickSet(g1, 1)], [1, 2]);
  assert.deepEqual([...clickSet(g1, 3)], [3]);
  const g2 = groupSelection(g1, new Set([1, 2, 3]));                        // the group goes in whole, shape 3 on its own
  assert.deepEqual(chainOf(g2, g2.shapes.find((s) => s.id === 1)!.group), [4, 5]);
  assert.equal(g2.shapes.find((s) => s.id === 3)!.group, 5);
  assert.equal(selectedGroup(g2, new Set([1, 2, 3]))!.id, 5);
  assert.equal(selectedGroup(g2, new Set([1, 2]))!.id, 4);                  // the inner group, picked whole (from the Layers list)
  assert.equal(selectedGroup(g2, new Set([1])), null);
});

test("grouping brings the shapes together in the layer order, at the topmost one", () => {
  const g = groupSelection(doc3, new Set([1, 3]));
  assert.deepEqual(g.shapes.map((s) => s.id), [2, 1, 3]);
});

test("Cmd+Shift+G takes the outermost group apart; what it held moves up a level", () => {
  const nested = groupSelection(groupSelection(doc3, new Set([1, 2])), new Set([1, 2, 3]));
  const once = ungroupSelection(nested, new Set([1, 2, 3]));
  assert.deepEqual(once.groups, [{ id: 4 }]);
  assert.equal(once.shapes.find((s) => s.id === 3)!.group, undefined);
  assert.equal(once.shapes.find((s) => s.id === 1)!.group, 4);
  const flat = ungroupSelection(once, new Set([1, 2]));
  assert.deepEqual(flat.groups, []);
  assert.ok(flat.shapes.every((s) => s.group === undefined));
});

test("a group animates as one block: a spin turns its shapes about the group's middle; a shape's own motion adds", () => {
  const spin = { ...ANIM_DEFAULTS.spin, duration: 1000, lag: 0 };
  const g = groupSelection(doc3, new Set([1, 2]));
  const animated: Doc = { ...g, groups: [{ id: 4, anims: [spin] }] };
  const scene = sceneOf(animated, "t", "t"), rig = rigOf(scene);
  assert.equal(scene.groups!.length, 1);
  assert.deepEqual(rig.chains, [[0], [0], []]);
  const once: Motion = { play: "once", hover: false, hold: 0 };
  const half = posedAt(scene, rig, once, 500).meshes;                      // half a turn about x = 25 (the group's middle)
  near(midX(half[0]), 45); near(midX(half[1]), 5);                          // the two swapped places
  near(midX(half[2]), 85);                                                  // the shape outside the group stays
  // a shape's own move inside a spinning group: it moves, and the group carries it round
  const moving: Doc = { ...animated, shapes: animated.shapes.map((s) => (s.id === 1 ? { ...s, anims: [{ ...ANIM_DEFAULTS.move, duration: 1, path: { from: [0, 0, 0], to: [10, 0, 0] } }] } : s)) };
  const sc2 = sceneOf(moving, "t", "t"), at0 = posedAt(sc2, rigOf(sc2), once, 0).meshes, mid = posedAt(sc2, rigOf(sc2), once, 500).meshes;
  near(midX(at0[0]), 5); near(midX(mid[0]), 50 - 15);                       // moved to 15, turned about 25 → 35
});

test("a group that appears hides every shape in it until it comes in", () => {
  const g = groupSelection(doc3, new Set([1, 2]));
  const animated: Doc = { ...g, groups: [{ id: 4, anims: [{ ...ANIM_DEFAULTS.appear, delay: 500, duration: 200 }] }] };
  const scene = sceneOf(animated, "t", "t"), rig = rigOf(scene), once: Motion = { play: "once", hover: false, hold: 0 };
  assert.deepEqual(posedAt(scene, rig, once, 100).meshes.map((m) => m.faces.length > 0), [false, false, true]);
  assert.deepEqual(posedAt(scene, rig, once, 900).meshes.map((m) => m.faces.length > 0), [true, true, true]);
});

test("copies keep their groups: a whole group copied is a new group; a shape copied alone stays in its group", () => {
  const g = groupSelection(doc3, new Set([1, 2]));                          // group 4
  const whole = addCopies(g, g.shapes.filter((s) => s.id !== 3), (s) => s);
  assert.deepEqual(whole.ids, [6, 7]);                                      // group 4's copy took id 5
  assert.deepEqual(whole.doc.groups!.map((x) => x.id), [4, 5]);
  assert.deepEqual(membersOf(whole.doc, 5), [6, 7]);
  const alone = addCopies(g, g.shapes.filter((s) => s.id === 1), (s) => s);
  assert.equal(alone.doc.shapes.find((s) => s.id === alone.ids[0])!.group, 4);
  assert.equal(alone.doc.groups!.length, 1);
});

test("framing: a lone part that flies away without coming back still frames its whole way; beside a still part it does not", () => {
  const fly = { ...ANIM_DEFAULTS.move, back: false, path: { from: [0, 0, 0] as [number, number, number], to: [100, 0, 0] as [number, number, number] } };
  const lone: Doc = { shapes: [sq(1, 0, { anims: [fly] })], nextId: 2 };
  const s1 = sceneOf(lone, "t", "t");
  const xs = reachOf(s1, rigOf(s1)).map(midX);
  assert.ok(xs.length > 0 && Math.max(...xs) > 90, "the lone ball's frame reaches its end");
  const beside: Doc = { shapes: [sq(1, 0, { anims: [fly] }), sq(2, 40)], nextId: 3 };
  const s2 = sceneOf(beside, "t", "t");
  assert.equal(reachOf(s2, rigOf(s2)).length, 0);                           // it flies out of the frame the still part sets
});

test("a spin about X turns a part over like a wheel, about a level line through its middle", () => {
  const spinX = { ...ANIM_DEFAULTS.spin, duration: 1000, lag: 0, axis: "x" as const };
  const doc: Doc = { shapes: [sq(1, 0, { anims: [spinX] })], nextId: 2 };
  const scene = sceneOf(doc, "t", "t"), rig = rigOf(scene), once: Motion = { play: "once", hover: false, hold: 0 };
  const zs = (t: number) => posedAt(scene, rig, once, t).meshes[0].faces.flatMap((f) => f.outer.map((p) => p[2]));
  near(Math.max(...zs(0)) - Math.min(...zs(0)), 2);                         // flat: its thickness
  near(Math.max(...zs(250)) - Math.min(...zs(250)), 10);                    // a quarter turn: stood up on its edge (10 deep)
  assert.deepEqual(rig.axes, [0]);
});

test("the camera frame: zooming keeps the point under the pointer where it was; a frame set by hand is the scene's camera", () => {
  const v = { S: 2, ox: 100, oy: 50 }, at: [number, number] = [150, 80], z = zoomFrame(v, 1.5, at);
  near(z.S, 3);
  // the world point under `at` before (u = (at - o) / S) lands on `at` again after
  near(z.ox + z.S * ((at[0] - v.ox) / v.S), at[0]); near(z.oy + z.S * ((at[1] - v.oy) / v.S), at[1]);
  const scene = sceneOf({ shapes: [sq(1, 0)], nextId: 2, frame: v }, "t", "t"), C = frameOf(scene);
  assert.deepEqual([C.S, C.ox, C.oy], [2, 100, 50]);
});

test("a spin about its own axis follows each part's own frame: two cards facing different ways each flip over their own width", () => {
  const card = (id: number, u: [number, number, number], n: [number, number, number]): ProfileShape => ({ id, kind: "profile", profile: { outer: rectRing(0, 0, 10, 20), holes: [] }, plane: { o: [id * 50, 0, 0], u, v: [0, 0, 1], n }, thickness: 1, radius: 0, anims: [{ ...ANIM_DEFAULTS.spin, dir: [1, 0, 0] }] });
  const doc: Doc = { shapes: [card(1, [1, 0, 0], [0, -1, 0]), card(2, [0, 1, 0], [1, 0, 0])], nextId: 3 };
  const rig = rigOf(sceneOf(doc, "t", "t"));
  assert.deepEqual(rig.axes.map((a) => (Array.isArray(a) ? a.map((x) => Math.round(x)) : a)), [[1, 0, 0], [0, 1, 0]]);
});
