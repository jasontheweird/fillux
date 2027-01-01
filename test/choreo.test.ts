import { test } from "node:test";
import assert from "node:assert/strict";
import { ANIM_DEFAULTS, cycleOf, endOf, holdOf, poseAt, type Ease, type Motion, type Mover } from "../src/scene/choreo";
import { pointAlong } from "../src/scene/move-path";

const loop: Motion = { play: "loop", hover: false, hold: 1000 };
const once: Motion = { ...loop, play: "once" };
const copies = (n: number, anims: Mover["anims"]): Mover[] => Array.from({ length: n }, (_, i) => ({ anims, copy: i, copies: n, height: 10 }));
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test("appear: copies come in one after another, from above, and settle in place", () => {
  const parts = copies(3, [{ ...ANIM_DEFAULTS.appear, duration: 500, stagger: 200 }]);
  const at = (t: number) => poseAt(parts, once, t);
  assert.deepEqual(at(100).map((p) => p.shown), [true, false, false]);      // only the first has started
  assert.ok(at(100)[0].dz > 0);                                              // still above its place
  assert.deepEqual(at(450).map((p) => p.shown), [true, true, true]);
  at(2000).forEach((p) => { assert.equal(p.shown, true); near(p.dz, 0); }); // all in place, and they stay (once)
  at(50000).forEach((p) => near(p.dz, 0));
});

test("a loop goes in, holds, goes out the way it came, and starts again", () => {
  const parts = copies(2, [{ ...ANIM_DEFAULTS.appear, duration: 500, stagger: 100 }]);
  const cycle = cycleOf(parts, loop);                                        // in 600, hold 1000, out 600, breath 300
  assert.equal(cycle, 2500);
  poseAt(parts, loop, 1200).forEach((p) => near(p.dz, 0));                  // holding
  assert.deepEqual(poseAt(parts, loop, 2210).map((p) => p.shown), [false, false]); // gone out
  assert.deepEqual(poseAt(parts, loop, cycle + 50).map((p) => p.shown), [true, false]); // in again
});

test("float and spin fit a whole number of periods into the loop, so a recorded loop joins up", () => {
  const parts: Mover[] = [{ anims: [{ ...ANIM_DEFAULTS.appear, duration: 500 }], height: 10 }, { anims: [{ ...ANIM_DEFAULTS.spin, duration: 1000 }], height: 10 }];
  const cycle = cycleOf(parts, loop);
  const a0 = poseAt(parts, loop, 0)[1].turn, a1 = poseAt(parts, loop, cycle - 1e-6)[1].turn;   // the same angle (whole turns apart)
  near(Math.cos(a0), Math.cos(a1), 1e-4); near(Math.sin(a0), Math.sin(a1), 1e-4);
  const f = copies(1, [{ ...ANIM_DEFAULTS.float, duration: 700, amount: 5 }]);
  const c = cycleOf(f, loop);
  near(poseAt(f, loop, 0)[0].dz, poseAt(f, loop, c)[0].dz, 1e-9);
  assert.ok(Math.max(...[100, 175, 300].map((t) => Math.abs(poseAt(f, loop, t)[0].dz))) > 4);
});

test("draw: lines go from nothing to whole", () => {
  const parts = copies(1, [{ ...ANIM_DEFAULTS.draw, duration: 1000 }]);
  near(poseAt(parts, once, 0)[0].draw, 0); near(poseAt(parts, once, 1000)[0].draw, 1);
  const mid = poseAt(parts, once, 500)[0].draw;
  assert.ok(mid > 0 && mid < 1);
});

test("parts with no motion stand still", () => {
  assert.deepEqual(poseAt([{ height: 10 }], loop, 1234), [{ shown: true, dz: 0, turn: 0, draw: 1, shift: [0, 0, 0] }]);
});

import { rectRing } from "../src/model/geom";
import { sceneOf } from "../editor/exports";
import type { Doc, ProfileShape } from "../editor/model";

test("an editor figure carries its motions: every repeat copy is a part that knows which copy it is", () => {
  const slab: ProfileShape = { id: 1, kind: "profile", profile: { outer: rectRing(5, 5, 10, 10), holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 2, radius: 0,
    repeats: [{ mode: "z", count: 4, gap: 2, radius: 0 }], anims: [{ ...ANIM_DEFAULTS.appear }] };
  const still: ProfileShape = { ...slab, id: 2, repeats: undefined, anims: undefined, plane: { ...slab.plane, o: [30, 0, 0] } };
  const doc: Doc = { shapes: [slab, still], nextId: 3, motion: { play: "once", hover: false, hold: 0 } };
  const s = sceneOf(doc, "t", "t");
  assert.equal(s.meshes.length, 5);
  assert.deepEqual(s.meshes.map((m) => m.copy ?? "-"), [0, 1, 2, 3, "-"]);
  assert.ok(s.meshes.slice(0, 4).every((m) => m.anims?.[0].kind === "appear" && m.copies === 4));
  assert.equal(s.meshes[4].anims, undefined);
  assert.deepEqual(s.motion, { play: "once", hover: false, hold: 0 });
});

test("spin with lag: each copy starts that share of a turn after the one before, runs its turns, then rests until the loop restarts", () => {
  const parts = copies(4, [{ ...ANIM_DEFAULTS.spin, duration: 1000, lag: 90 }]);
  const cycle = cycleOf(parts, loop);
  assert.equal(cycle, 3 * 250 + 1000);                                         // the last copy starts 750 ms in, turns once
  const at = (t: number) => poseAt(parts, loop, t).map((p) => p.turn);
  const mid = at(600);
  assert.ok(mid[0] > mid[1] && mid[1] > mid[2] && mid[3] === 0);              // out of step; the last has not started
  at(cycle - 1).slice(0, 3).forEach((x) => near(x, 2 * Math.PI));              // the first three are done: back as they were
  assert.deepEqual(at(cycle + 10).slice(1), [0, 0, 0]);                         // the next loop starts over
});
import { expandRepeat } from "../editor/repeat-expand";

test("expanding an animated repeat keeps each piece's place, so the motion plays the same", () => {
  const stack: ProfileShape = { id: 1, kind: "profile", profile: { outer: rectRing(5, 5, 10, 10), holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 2, radius: 0,
    repeats: [{ mode: "z", count: 5, gap: 2, radius: 0 }], anims: [{ ...ANIM_DEFAULTS.spin, lag: 20 }] };
  let id = 10;
  const before = sceneOf({ shapes: [stack], nextId: 2 }, "t", "t"), after = sceneOf({ shapes: expandRepeat(stack, () => id++), nextId: id }, "t", "t");
  assert.deepEqual(after.meshes.map((m) => m.copy), before.meshes.map((m) => m.copy));
  const m: Motion = { play: "loop", hover: false, hold: 0 };
  const pose = (s: typeof before) => poseAt(s.meshes.map((x) => ({ ...x, height: 2 })), m, 700).map((p) => p.turn.toFixed(6));
  assert.deepEqual(pose(after), pose(before));
});

test("played once, a spin with times turns that many, each copy after its own lag, and rests where it began", () => {
  const parts = copies(3, [{ ...ANIM_DEFAULTS.spin, duration: 1000, lag: 90, times: 2 }]);
  const mid = poseAt(parts, once, 1200).map((p) => p.turn);
  assert.ok(mid[0] > mid[1] && mid[1] > mid[2]);                               // turning, out of step
  const end = endOf(parts, once);
  near(end, 2000 + 1000 * (90 * 2) / 360);                                     // the last copy ends half a turn later
  poseAt(parts, once, end + 1).forEach((p) => near(p.turn, 4 * Math.PI));       // two whole turns each: back as it was
  assert.equal(endOf(copies(1, [{ ...ANIM_DEFAULTS.spin, duration: 1000 }]), once), 1000);   // no times: one turn
  const f = copies(1, [{ ...ANIM_DEFAULTS.float, duration: 500, times: 3, amount: 5 }]);
  near(poseAt(f, once, 5000)[0].dz, 0, 1e-9);                                  // a float with times ends at rest too
});
import { pivotsOf, turnedAbout } from "../src/scene/mesh-scene";

test("spin around together: parts turn about their shared middle like a turntable; around a point: about that point", () => {
  const sq = (id: number, x: number, around: ProfileShape["anims"]): ProfileShape => ({ id, kind: "profile", profile: { outer: rectRing(5, 5, 10, 10), holes: [] }, plane: { o: [x, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 2, radius: 0, anims: around });
  const spin = (around: "group" | [number, number]) => [{ ...ANIM_DEFAULTS.spin, around }];
  const s = sceneOf({ shapes: [sq(1, 0, spin("group")), sq(2, 40, spin("group"))], nextId: 3 }, "t", "t");
  const pv = pivotsOf(s.meshes);
  assert.deepEqual(pv, [[25, 5], [25, 5]]);                                   // the middle of both
  const mid = (m: (typeof s.meshes)[0]) => { const xs = m.faces.flatMap((f) => f.outer.map((p) => p[0])); return (Math.min(...xs) + Math.max(...xs)) / 2; };
  const half = s.meshes.map((m, i) => turnedAbout(m, Math.PI, pv[i]));
  near(mid(half[0]), 45); near(mid(half[1]), 5);                              // half a turn: they have swapped places
  const p = sceneOf({ shapes: [sq(1, 0, spin([100, 5]))], nextId: 2 }, "t", "t");
  assert.deepEqual(pivotsOf(p.meshes), [[100, 5]]);
  near(mid(turnedAbout(p.meshes[0], Math.PI, [100, 5])), 195);                // swung round to the far side of the point
});

test("move: travels from one point to the other, and comes back on the way out when asked", () => {
  const go = { ...ANIM_DEFAULTS.move, duration: 1000, path: { from: [0, 0, 0] as [number, number, number], to: [100, 0, 50] as [number, number, number] } };
  const back = [{ anims: [{ ...go, back: true }], height: 10 }];
  const cycle = cycleOf(back, loop);
  assert.equal(cycle, 1000 * 2 + 1000 + 300);                                 // in, hold, back, a breath
  near(poseAt(back, loop, 0)[0].shift[0], 0);
  near(poseAt(back, loop, 500)[0].shift[0], 50);                              // half way (eased in and out: symmetric)
  assert.deepEqual(poseAt(back, loop, 1500)[0].shift, [100, 0, 50]);          // holding at the end
  near(poseAt(back, loop, 2500)[0].shift[0], 50);                             // half way back
  near(poseAt(back, loop, cycle - 10)[0].shift[0], 0);                        // home before the next loop
});

test("move without coming back: stays at the end, then starts over from the start, and the loop has no way out", () => {
  const go = { ...ANIM_DEFAULTS.move, duration: 1000, back: false, path: { from: [-200, 0, 0] as [number, number, number], to: [200, 0, 0] as [number, number, number] } };
  const parts = [{ anims: [go], height: 10 }];
  const cycle = cycleOf(parts, loop);
  assert.equal(cycle, 1000 + 1000 + 300);                                     // in, hold, a breath: nothing plays back
  near(poseAt(parts, loop, 0)[0].shift[0], -200);                             // flies in from the start
  near(poseAt(parts, loop, 1000)[0].shift[0], 200);                           // and out to the end
  near(poseAt(parts, loop, cycle - 10)[0].shift[0], 200);                     // still out there
  near(poseAt(parts, loop, cycle + 1)[0].shift[0], -200, 1e-3);               // the next loop starts over
  near(poseAt(parts, once, 50000)[0].shift[0], 200);                          // once: stays at the end
});

test("a move next to an appear: the loop still plays the appear back, the move stays", () => {
  const parts = [{ anims: [{ ...ANIM_DEFAULTS.move, duration: 1000, back: false }], height: 10 }, { anims: [{ ...ANIM_DEFAULTS.appear, duration: 1000, stagger: 0 }], height: 10 }];
  const cycle = cycleOf(parts, loop), out = poseAt(parts, loop, 2500);
  assert.equal(cycle, 1000 * 2 + 1000 + 300);
  near(out[0].shift[0], 80);                                                  // the move holds at its end
  assert.ok(out[1].dz > 0);                                                   // the appear is on its way back out
});

test("move path: no handles is a straight line; handles bend it, the ends stay put, and travel goes evenly by length", () => {
  const straight = { from: [0, 0, 0] as [number, number, number], to: [90, 0, 0] as [number, number, number] };
  near(pointAlong(straight, 0.5)[0], 45); near(pointAlong(straight, 0.5)[2], 0);
  const arc = { ...straight, c1: [0, 0, 60] as [number, number, number], c2: [0, 0, 60] as [number, number, number] };  // both handles up: a hump
  assert.deepEqual(pointAlong(arc, 0), [0, 0, 0]);
  const end = pointAlong(arc, 1); near(end[0], 90); near(end[2], 0);
  const mid = pointAlong(arc, 0.5); near(mid[0], 45, 1e-6); near(mid[2], 45, 1e-6);   // the top of the hump (3/4 of 60)
  // evenly by length: ten equal steps along the hump are near enough equal
  const pts = Array.from({ length: 11 }, (_, i) => pointAlong(arc, i / 10)), steps = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[2] - pts[i][2]));
  assert.ok(Math.max(...steps) / Math.min(...steps) < 1.05, steps.join(" "));
  const anim = { ...ANIM_DEFAULTS.move, duration: 1000, path: arc };
  near(poseAt([{ anims: [anim], height: 10 }], once, 500)[0].shift[2], 45, 1e-6);   // half the time: the top of the hump
});

test("several moves on one shape are legs of one trip: each starts where the last ended, after it and its own wait", () => {
  const o = (x: number, z = 0): [number, number, number] => [x, 0, z];
  const leg1 = { ...ANIM_DEFAULTS.move, duration: 1000, back: true, path: { from: o(0), to: o(100) } };
  const leg2 = { ...ANIM_DEFAULTS.move, duration: 500, delay: 200, path: { from: o(-999), to: o(100, 60) } };   // its own start is ignored
  const parts = [{ anims: [leg1, leg2], height: 10 }];
  assert.equal(cycleOf(parts, loop), 1700 * 2 + 1000 + 300);                 // trip 1000 + 200 + 500 there, the same back
  near(poseAt(parts, loop, 1000)[0].shift[0], 100);                           // end of leg 1
  near(poseAt(parts, loop, 1100)[0].shift[2], 0);                             // waiting at B
  near(poseAt(parts, loop, 1450)[0].shift[2], 30);                            // half way up leg 2, from B
  near(poseAt(parts, loop, 1700)[0].shift[2], 60);                            // at C
  near(poseAt(parts, loop, 2700 + 250)[0].shift[2], 30);                      // the way back runs leg 2 backwards first
  near(poseAt(parts, loop, 2700 + 1700 - 1)[0].shift[0], 0, 1e-2);            // home
});

test("move easing: linear is steady, in starts slow, out ends slow, in-out both; the ends are the same for all", () => {
  const leg = (ease?: Ease) => [{ anims: [{ ...ANIM_DEFAULTS.move, duration: 1000, ease, path: { from: [0, 0, 0] as [number, number, number], to: [100, 0, 0] as [number, number, number] } }], height: 10 }];
  const x = (ease: Ease | undefined, t: number) => poseAt(leg(ease), once, t)[0].shift[0];
  near(x("linear", 250), 25, 1e-6);
  assert.ok(x("in", 250) < 25 && x("out", 250) > 25);
  near(x(undefined, 500), 50, 1e-3); near(x("inOut", 250), x(undefined, 250));  // in-out is the default
  for (const e of ["linear", "in", "out", "inOut"] as Ease[]) { near(x(e, 0), 0); near(x(e, 1000), 100, 1e-6); }
});

test("move velocity as a curve: the speed at each end is y1 / x1 and (1 - y2) / (1 - x2) of the average", () => {
  const leg = [{ anims: [{ ...ANIM_DEFAULTS.move, duration: 1000, ease: [0.25, 0.5, 0.75, 1] as [number, number, number, number], path: { from: [0, 0, 0] as [number, number, number], to: [100, 0, 0] as [number, number, number] } }], height: 10 }];
  const x = (t: number) => poseAt(leg, once, t)[0].shift[0];
  near(x(10) / 10, 2 * 100 / 1000, 0.01);                                      // leaves A at twice the average speed
  near((x(1000) - x(990)) / 10, 0, 0.01);                                       // arrives at B at rest
  near(x(1000), 100, 1e-6);
});

test("spin, delay per copy: each copy starts that much after the one before; the loop holds them all, and a longer one rests", () => {
  const spin = { ...ANIM_DEFAULTS.spin, duration: 1000, lag: 0, stagger: 1000 };
  const parts = [0, 1, 2].map((copy) => ({ anims: [spin], copy, copies: 3, height: 10 }));
  const lp: Motion = { play: "loop", hover: false, hold: 0 };
  assert.equal(cycleOf(parts, lp), 3000);                                     // the last copy starts at 2 s and turns once
  const at = (t: number, m = lp) => poseAt(parts, m, t).map((p) => p.turn);
  const t500 = at(500);
  assert.ok(t500[0] > 0 && t500[1] === 0 && t500[2] === 0);               // only the first has started
  near(at(2500)[2], Math.PI);                                               // the third: half a turn by 2.5 s
  // a 5 s loop: from 3 s to 5 s every copy rests where it began, then all start over
  const long = { ...lp, length: 5000 };
  at(4000, long).forEach((x) => near(Math.cos(x), 1, 1e-9));
  assert.deepEqual(at(5100, long).slice(1), [0, 0]);
});
test("a loop set longer by hand: the extra time is held still before going back; never shorter than the motions need", () => {
  const parts: Mover[] = [{ anims: [{ ...ANIM_DEFAULTS.appear, duration: 1000, stagger: 0 }], height: 10 }];
  const auto: Motion = { play: "loop", hover: false, hold: 500 };
  const a = cycleOf(parts, auto);
  assert.equal(cycleOf(parts, { ...auto, length: a + 3000 }), a + 3000);
  assert.equal(holdOf(parts, { ...auto, length: a + 3000 }), 3500);
  assert.equal(cycleOf(parts, { ...auto, length: 10 }), a);                // too short: the motions' own length
  const spinOnly: Mover[] = [{ anims: [{ ...ANIM_DEFAULTS.spin, duration: 1000 }], height: 10 }];
  assert.equal(cycleOf(spinOnly, { ...auto, length: 4000 }), 4000);
});
