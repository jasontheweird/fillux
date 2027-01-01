import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj, towardViewer } from "../src/core/iso";
import { DEFAULT_LOOK, drawFilled } from "../src/model/fill";
import { dot, type V3 } from "../src/model/geom";
import { baseMeshOf, VIEWS, type ProfileShape } from "../editor/model";
import { aimTaper, asMeshShape, bakeTaper, flatSideAt, liveTaper, taperMesh, tapered, taperScale, taperStart, type TaperStart } from "../editor/taper";
import { rotateShapeBy } from "../editor/rotate";
import type { MeshShape, Shape } from "../editor/model";

// hold a key and drag on a face; it shrinks toward a point (largest: the face as it was).
const C = Cam(VIEWS.iso.az, VIEWS.iso.k, 1), P = proj(C), toward = towardViewer(C);
const floor = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } as ProfileShape["plane"];
const square = { outer: [[0, 0], [100, 0], [100, 100], [0, 100]] as [number, number][], holes: [] };
const solid = (radius: number): ProfileShape => ({ id: 1, kind: "profile", fill: "#FF6D00", radius, thickness: 30, profile: square, plane: floor });
const LID = { n: [0, 0, 1] as V3, d: 30 };
const planar = (r: V3[], n: V3) => r.every((q) => Math.abs(dot(n, q) - dot(n, r[0])) < 1e-6);

test("a box's lid tapered to nothing is a pyramid: the apex over the lid's centre, four leaning sides", () => {
  const m = taperMesh(baseMeshOf(solid(0)), LID, 0);
  const tops = m.faces.flatMap((f) => f.outer).filter((q) => q[2] > 1);
  assert.ok(tops.every((q) => Math.abs(q[0] - 50) < 1e-6 && Math.abs(q[1] - 50) < 1e-6 && Math.abs(q[2] - 30) < 1e-6));
  assert.equal(m.faces.length, 5);                                           // base + 4 triangles, the lid is gone
  assert.ok(m.faces.slice(1).every((f) => f.outer.length === 3 && f.n[2] > 0));   // sides lean up, normals from their shape
});

test("halfway, every face stays flat and the lid is half as wide", () => {
  const m = taperMesh(baseMeshOf(solid(0)), LID, 0.5);
  assert.ok(m.faces.every((f) => planar(f.outer, f.n)));
  const lid = m.faces.find((f) => f.n[2] > 0.99)!, xs = lid.outer.map((q) => q[0]);
  assert.equal(Math.max(...xs) - Math.min(...xs), 50);
});

test("a cylinder's lid tapered to a point is a cone whose wall is one shape in one tone", () => {
  const dr = drawFilled(P, C, [taperMesh(baseMeshOf(solid(50)), LID, 0)], [0], ["#FF6D00"], DEFAULT_LOOK);
  assert.equal(dr.parts[0].faces.length, 1);
  assert.equal((dr.parts[0].faces[0].d.match(/M/g) ?? []).length, 1);
});

test("a round side is not a flat face: taper refuses it", () => {
  const m = baseMeshOf(solid(50)), wall = m.faces.find((f) => Math.abs(f.n[2]) < 0.1 && dot(f.n, toward) > 0.3)!;
  const mid = wall.outer.reduce((t, q) => [t[0] + q[0] / 4, t[1] + q[1] / 4, t[2] + q[2] / 4] as V3, [0, 0, 0] as V3);
  assert.equal(flatSideAt(m, P, toward, P(...mid) as [number, number]), "curved");
});

test("one direction only: toward the centre shrinks, past the object it stays a point, back the other way restores", () => {
  const s = solid(0), at = P(80, 80, 30) as [number, number], t = taperStart(s, P, toward, at);
  assert.ok(typeof t !== "string");
  const centre = P(50, 50, 30);
  const along = (f: number): [number, number] => [at[0] + (centre[0] - at[0]) * f, at[1] + (centre[1] - at[1]) * f];
  assert.equal(taperScale(t, at), 1);
  assert.ok(Math.abs(taperScale(t, along(0.5)) - 0.5) < 1e-9);
  assert.equal(taperScale(t, along(1)), 0);
  assert.equal(taperScale(t, along(3)), 0);                                   // far past the object: still a point
  assert.ok(Math.abs(taperScale(t, along(0.25)) - 0.75) < 1e-9);             // back again: it grows
  assert.equal(taperScale(t, along(-2)), 1);                                  // never bigger than it was
  const side: [number, number] = [along(0.5)[0] - (centre[1] - at[1]), along(0.5)[1] + (centre[0] - at[0])];
  assert.ok(Math.abs(taperScale(t, side) - 0.5) < 1e-9);                      // sideways moves do nothing
});

test("the tapered solid keeps its colour, name and id as a mesh shape", () => {
  const s = { ...solid(0), name: "Tip", fill: "#123456" }, m = asMeshShape(s, baseMeshOf(s));
  assert.equal(m.kind, "mesh"); assert.equal(m.id, 1); assert.equal(m.name, "Tip"); assert.equal(m.fill, "#123456");
  assert.ok(!("profile" in m) && !("thickness" in m));
});

test("a cone's wall is a round side (one tone) at any angle, as a cylinder's is", async () => {
  const { smoothSurfaces } = await import("../src/model/fill");
  const cone = taperMesh(baseMeshOf(solid(50)), LID, 0), surf = smoothSurfaces(cone, toward);
  const wall = cone.faces.findIndex((f) => f.outer.length === 3);
  assert.equal(surf[wall].roundSide, true);
  const half = taperMesh(baseMeshOf(solid(50)), LID, 0.4), s2 = smoothSurfaces(half, toward);
  assert.equal(s2[half.faces.findIndex((f) => Math.abs(f.n[2]) > 0.05 && Math.abs(f.n[2]) < 0.99)].roundSide, true);
});

test("a pyramid's two seen slopes take the two side tones, not one flat lid colour", () => {
  const dr = drawFilled(P, C, [taperMesh(baseMeshOf(solid(0)), LID, 0)], [0], ["#FF6D00"], DEFAULT_LOOK);
  assert.deepEqual([...new Set(dr.parts[0].faces.map((f) => f.tone))].sort(), ["left", "right"]);
});

// "once it is a cone there is no way back": a tapered solid can always be opened again.
type Pt = [number, number];
const drag = (s: Shape, from: Pt, to: Pt): Shape => {
  const t = taperStart(s, P, toward, from);
  assert.ok(typeof t !== "string", String(t));
  const a = aimTaper(t as TaperStart, to);
  return tapered(s, a, taperScale(a, to));
};
const lidOf = (s: Shape) => (s.kind === "profile" ? s.taper?.top ?? 1 : NaN);

test("a cylinder made a cone in one drag opens again in a later one, all the way back to the cylinder", () => {
  const c = P(50, 50, 30) as Pt, cone = drag(solid(50), P(90, 50, 30) as Pt, c);
  assert.equal(lidOf(cone), 0);
  const press: Pt = [c[0], c[1] + 20];                                         // on the cone, under its tip
  const half = drag(cone, press, [press[0] - 20, press[1]]);
  assert.ok(lidOf(half) > 0.05 && lidOf(half) < 1);
  assert.ok(lidOf(drag(cone, press, [press[0] + 20, press[1]])) > 0.05);       // either way opens a point
  const whole = drag(cone, press, [press[0] - 500, press[1]]);
  assert.deepEqual(whole, solid(50));                                          // the very same drawn shape
});

test("a pyramid opens again when a slope is pressed", () => {
  const c = P(50, 50, 30) as Pt, pyr = drag(solid(0), P(80, 80, 30) as Pt, c);
  assert.equal(lidOf(pyr), 0);
  assert.deepEqual(drag(pyr, [c[0] + 8, c[1] + 25], [c[0] - 500, c[1] + 25]), solid(0));
});

test("partway, the wall of a round solid takes hold of its lid again", () => {
  const s: Shape = { ...solid(50), taper: { top: 0.5 } }, c = P(50, 50, 30) as Pt, press: Pt = [c[0], c[1] + 35];
  assert.ok(lidOf(drag(s, press, [press[0], press[1] + 15])) > 0.5);           // away from the lid: opens
  assert.ok(lidOf(drag(s, press, [press[0], press[1] - 15])) < 0.5);           // toward it: closes
});

test("a side face tapered to a point opens again too, also after the solid was moved and turned", () => {
  const mid = P(100, 50, 15) as Pt, s = drag(solid(0), P(100, 80, 15) as Pt, mid) as MeshShape;
  assert.equal(s.kind, "mesh");
  assert.equal(liveTaper(s)!.s, 0);
  const a = 0.3, turnZ: [V3, V3, V3] = [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
  const moved = rotateShapeBy({ ...s, offset: [40, 10, 0] }, turnZ as never, [0, 0, 0]) as MeshShape;
  const live = liveTaper(moved);
  assert.ok(live);
  const open = tapered(moved, { id: 1, from: live.mesh, side: live.side, start: [0, 0], s0: 0, dir: null, rate: 1 }, 1) as MeshShape;
  assert.equal(baseMeshOf(open).faces.length, 6);                              // a whole box again
});

test("a tapered solid keeps its outline: thickness still works, Pathfinder gets the real cone", () => {
  const s: ProfileShape = { ...solid(50), taper: { top: 0 } };
  const top = (q: Shape) => Math.max(...baseMeshOf(q).faces.flatMap((f) => f.outer).map((p) => p[2]));
  assert.equal(top(s), 30); assert.equal(top({ ...s, thickness: 80 }), 80);
  const [b] = bakeTaper([s]);
  assert.equal(b.kind, "mesh");
  assert.equal(baseMeshOf(b).faces.length, baseMeshOf(s).faces.length);
});

// a round wall came out in stripes; an oval solid's leaning wall shares no axis, yet it is one shape.
test("an oval solid tapered, lying at any angle: its wall is one shape, and a gentle slope stays apart from its lid", () => {
  const oval = (thickness: number, top: number): ProfileShape => ({ ...solid(0), radius: 0, thickness, taper: { top },
    profile: { outer: Array.from({ length: 72 }, (_, i) => [80 * Math.cos((i * Math.PI) / 36), 35 * Math.sin((i * Math.PI) / 36)] as [number, number]), holes: [] } });
  const turn = (a: number): [V3, V3, V3] => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
  for (const [h, top] of [[60, 0], [60, 0.4], [25, 0.9], [4, 0.5]]) for (let a = -3; a <= 3; a += 0.5) {
    const m = baseMeshOf(rotateShapeBy(oval(h, top), turn(a) as never, [0, 0, 0]));
    const dr = drawFilled(P, C, [m], [0], ["#FF6D00"], DEFAULT_LOOK), pieces = dr.parts[0].faces.reduce((t, f) => t + (f.d.match(/M/g) ?? []).length, 0);
    assert.ok(pieces <= 3, `height ${h}, top ${top}, turned ${a}: ${pieces} pieces`);
  }
  const low = drawFilled(P, C, [baseMeshOf(oval(4, 0.5))], [0], ["#FF6D00"], DEFAULT_LOOK).parts[0].faces;
  assert.equal(new Set(low.map((f) => f.fill)).size, 2);                       // lid and slope in two tones
});
