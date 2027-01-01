import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj, towardViewer } from "../src/core/iso";
import { DEFAULT_LOOK, drawFilled } from "../src/model/fill";
import { cross, dot, sub, type Mesh, type V2, type V3 } from "../src/model/geom";
import { baseMeshOf, cutSource, meshOf, type ProfileShape } from "../editor/model";
import { chartOf, hiddenPoint, partAt, type Cut } from "../editor/cuts";
import { lineFor, withCut, withoutCutAt } from "../editor/scissors";
import { rotateShapeBy } from "../editor/rotate";
import { asMeshShape, bakeTaper } from "../editor/taper";
import { checkDoc } from "../editor/doc-check";
import { filledSvg, docFromSvg } from "../editor/filled-svg";

// a rounded side is not split by the light; the Scissors cut any face into faces.
const C = Cam(45, Math.tan(Math.PI / 6), 1), P = proj(C), toward = towardViewer(C);
const solid = (radius: number, o: Partial<ProfileShape> = {}): ProfileShape => ({ id: 1, kind: "profile", fill: "#FF6D00", radius, thickness: 30, profile: { outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, ...o });
const area = (m: Mesh) => m.faces.reduce((t, f) => t + [f.outer, ...f.holes].reduce((s, r, i) => { let v: V3 = [0, 0, 0]; for (let k = 1; k + 1 < r.length; k++) { const c = cross(sub(r[k], r[0]), sub(r[k + 1], r[0])); v = [v[0] + c[0], v[1] + c[1], v[2] + c[2]]; } return s + (i ? -1 : 1) * Math.hypot(...v) / 2; }, 0), 0);
const draw = (s: ProfileShape) => drawFilled(P, C, [meshOf(s)], [0], [s.fill!], DEFAULT_LOOK, [s.faceFills]).parts[0].faces;
const parts = (s: ProfileShape) => [...new Set(baseMeshOf(s).faces.map((f) => f.part))];
const across = (on: string, x: number): Cut => ({ on, a: [x, 0], b: [x, 1] });
const seen = (s: ProfileShape, x: number): Cut => ({ ...across("r0.0", x), open: hiddenPoint(chartOf(cutSource(s)), "r0.0", toward) });

test("laying the faces out changes nothing: the same area, outward normals, for boxes, rounds, holes and tapers", () => {
  const hole: V2[] = [[30, 30], [60, 30], [60, 60], [30, 60]];
  for (const s of [solid(0), solid(20), solid(50), solid(10, { profile: { outer: solid(0).profile.outer, holes: [hole] } }), solid(20, { taper: { top: 0.5 } }), solid(50, { taper: { top: 0 } }), solid(0, { profile: { outer: [[0, 0], [0, 100], [100, 0]], holes: [] } })]) {
    const cut = withCut(s, { on: "bottom", a: [0.5, 0], b: [0.5, 1] })!, a = baseMeshOf(s), b = baseMeshOf(cut);
    assert.ok(Math.abs(area(a) - area(b)) < 1e-3 * area(a), `${area(a)} / ${area(b)}`);
    const mid: V3 = [50, 50, 15];
    if (!s.profile.holes.length && s.profile.outer.length === 4) for (const f of b.faces) assert.ok(dot(f.n, sub(f.outer[0], mid)) > -1e-6);
  }
});

test("one cut across a rounded side makes a light and a dark part, wherever round it the cut is", () => {
  assert.equal(draw(solid(20)).length, 2);
  for (let x = 0.02; x < 1; x += 0.07) {
    const s = withCut(solid(20), seen(solid(20), x))!;
    assert.deepEqual(parts(s).sort(), ["bottom", "r0.0/a", "r0.0/b", "top"]);
    assert.ok(Math.abs(area(baseMeshOf(s)) - area(baseMeshOf(solid(20)))) < 1);
    assert.ok(draw(s).every((f) => (f.d.match(/M/g) ?? []).length === 1), `at ${x}`);
  }
});

test("cutting on: the front corner, then the parts again, up and down and aslant; every part stays one piece", () => {
  const marks = chartOf(cutSource(solid(20))).marks.map((m) => m.x);
  assert.equal(marks.length, 4);
  let s = withCut(solid(20), across("r0.0", marks[0]))!;
  s = withCut(s, { on: "r0.0/a", a: [0, 0.5], b: [0.3, 0.5] })!;
  assert.equal(parts(s).length, 5);
  const b = chartOf(cutSource(s)).parts.find((p) => p.id === "r0.0/b")!, x = b.bits.map((q) => q.ring[0][0])[Math.floor(b.bits.length / 2)];
  s = withCut(s, { on: "r0.0/b", a: [x, 0], b: [x + 0.1, 1] })!;
  assert.equal(parts(s).length, 6);
  assert.ok(Math.abs(area(baseMeshOf(s)) - area(baseMeshOf(solid(20)))) < 1);
});

test("a flat side and a lid are cut along a drawn line; a line beside the face does nothing", () => {
  const s = withCut(withCut(solid(0), { on: "top", a: [0.1, 0.2], b: [0.8, 0.9] })!, across("r0.1", 0.4))!;
  assert.deepEqual(parts(s).sort(), ["bottom", "r0.0", "r0.1/a", "r0.1/b", "r0.2", "r0.3", "top/a", "top/b"]);
  assert.equal(withCut(solid(0), { on: "top", a: [2, 0], b: [2, 1] }), null);
  assert.equal(withCut(solid(0), across("r0.1", 0.9)), null);
});

test("the pointer finds the part and its place there; a click cuts across, a nearly straight drag is straight", () => {
  for (const s of [solid(0), solid(20), solid(50, { taper: { top: 0.5 } })]) {
    const c = chartOf(cutSource(s));
    for (const part of c.parts) for (const b of part.bits) {
      if (dot(b.n, toward) <= 0.05) continue;
      const q: V2 = [b.ring.reduce((t, p) => t + p[0], 0) / b.ring.length, b.ring.reduce((t, p) => t + p[1], 0) / b.ring.length];
      const hit = partAt(c, P, toward, P(...b.place(q)).slice(0, 2) as V2)!;
      assert.equal(hit.id, part.id); assert.ok(Math.hypot(hit.at[0] - q[0], hit.at[1] - q[1]) < 1e-3);
    }
  }
  const c = chartOf(cutSource(solid(20))), spot = { id: "r0.0", wall: true, ring: 0, at: [0.3, 0.4] as V2 };
  assert.deepEqual(lineFor(c, spot, null), across("r0.0", 0.3));
  assert.equal(lineFor(c, spot, [0.301, 0.9])!.a[0], lineFor(c, spot, [0.301, 0.9])!.b[0]);
  assert.equal(lineFor(c, { id: "top", wall: false, ring: 0, at: [0.5, 0.5] }, null), null);
});

test("colours: both parts keep the face's, each then takes its own; joining gives one face back", () => {
  const red = solid(20, { faceFills: [{ n: [1, 0, 0], fill: "#AA0000" }] }), front = chartOf(cutSource(red)).marks.map((m) => seen(red, m.x)).find((q) => draw(withCut(red, q)!).length === 3)!, cut = withCut(red, front)!;
  assert.ok(draw(cut).filter((f) => f.fill === "#AA0000").length >= 1 && draw(cut).every((f) => f.tone === "top" || f.fill === "#AA0000"));
  const two = { ...cut, faceFills: cut.faceFills!.map((f) => (f.part === "r0.0/a" ? { ...f, fill: "#00AA00" } : f)) };
  assert.deepEqual(new Set(draw(two).filter((f) => f.tone !== "top").map((f) => f.fill)).size, draw(two).filter((f) => f.tone !== "top").length);
  const joined = withoutCutAt(two, 0);
  assert.equal(joined.cuts, undefined); assert.equal(draw(joined).length, 2); assert.equal(joined.faceFills!.length, 1); assert.equal(joined.faceFills![0].part, undefined);
});

test("cuts follow the solid: turned, thickened, repeated, made a mesh, saved and opened; Pathfinder starts whole", () => {
  const s = withCut(solid(20, { faceFills: [{ n: [1, 0, 0], fill: "#AA0000" }] }), across("r0.0", 0.3))!;
  const t = rotateShapeBy(s, [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [0, 0, 0]) as ProfileShape;
  assert.equal(parts(t).length, 4); assert.equal(parts({ ...s, thickness: 90 }).length, 4);
  const two = meshOf({ ...s, repeats: [{ mode: "x", count: 2, gap: 20 } as never] });
  assert.equal(new Set(two.faces.map((f) => f.part)).size, 4);
  assert.equal(new Set(baseMeshOf(asMeshShape(s, baseMeshOf(s))).faces.map((f) => f.part)).size, 4);
  const doc = { shapes: [s], nextId: 2 };
  assert.deepEqual(checkDoc(doc), []); assert.deepEqual(docFromSvg(filledSvg(doc, "t")), JSON.parse(JSON.stringify(doc)));
  assert.equal((bakeTaper([s])[0] as ProfileShape).cuts, undefined);
  assert.ok(s.faceFills!.every((f) => f.part)); assert.deepEqual((bakeTaper([s])[0] as ProfileShape).faceFills!.map((f) => [f.part, f.fill]), s.faceFills!.map((f) => [undefined, f.fill]));
});
