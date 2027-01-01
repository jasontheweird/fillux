import { test } from "node:test";
import assert from "node:assert/strict";
import { ellipseRing, rectRing, type V3 } from "../src/model/geom";
import { Cam, proj } from "../src/core/iso";
import { baseMeshOf, planePoint, type Doc, type ProfileShape } from "../editor/model";
import { towardView } from "../editor/screen-handles";
import { attach, faceOn, facePlane, LIFT } from "../editor/isolate";
import { applyTurn, axisTurn, rotateShapeBy } from "../editor/rotate";

const norm = (a: V3): V3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const box: ProfileShape = { id: 1, kind: "profile", profile: { outer: rectRing(0, 0, 20, 20), holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 10, radius: 0 };
const disc: ProfileShape = { ...box, id: 2, profile: { outer: ellipseRing(0, 0, 10, 10), holes: [] } };

test("faceOn looks straight at the face: the view direction is its normal", () => {
  for (const n of [[0, 1, 0], [1, 0, 0], [0.3, 0.8, 0.5], [-0.6, 0.2, -0.4], [0, 0, 1]] as V3[]) {
    const f = faceOn(n), t = norm(towardView(Cam(f.az, f.k, 1)));
    assert.ok(dot(t, norm(n)) > 0.9999, `normal ${n}`);
  }
});

test("on the face plane, a unit square shows on screen as an upright square (u right, v up)", () => {
  const turned = rotateShapeBy(box, axisTurn(norm([1, 1, 0.3]), 0.7), [0, 0, 5]) as ProfileShape;
  const mesh = baseMeshOf(turned), top = applyTurn(axisTurn(norm([1, 1, 0.3]), 0.7), [0, 0, 1]);
  const pl = facePlane(mesh, top)!;
  assert.ok(pl);
  const f = faceOn(top), P = proj(Cam(f.az, f.k, 1));
  const a = P(...planePoint(pl, [0, 0])), b = P(...planePoint(pl, [1, 0])), c = P(...planePoint(pl, [0, 1]));
  assert.ok(Math.abs(b[0] - a[0] - 1) < 1e-6 && Math.abs(b[1] - a[1]) < 1e-6, "u goes right");
  assert.ok(Math.abs(c[1] - a[1] + 1) < 1e-6 && Math.abs(c[0] - a[0]) < 1e-6, "v goes up");
  // lifted a hair off the face, towards the viewer
  const onFace = mesh.faces.find((q) => dot(norm(q.n), top) > 0.9999)!.outer[0];
  assert.ok(Math.abs(dot([pl.o[0] - onFace[0], pl.o[1] - onFace[1], pl.o[2] - onFace[2]], top) - LIFT) < 1e-6);
});

test("a disc's flat lid has a plane; its round side has none", () => {
  const mesh = baseMeshOf(disc);
  assert.ok(facePlane(mesh, [0, 0, 1]));
  const side = mesh.faces.find((q) => Math.abs(q.n[2]) < 0.1)!;
  assert.equal(facePlane(mesh, side.n), null);
});

test("attach groups the drawings with the object once, then adds later ones to that same group", () => {
  const deco = (id: number): ProfileShape => ({ ...box, id, thickness: 0 });
  let doc: Doc = { shapes: [box, deco(5)], nextId: 6 };
  doc = attach(doc, 1, [5]);
  assert.equal(doc.groups!.length, 1);
  const g = doc.groups![0].id;
  assert.ok(doc.shapes.every((s) => s.group === g));
  doc = attach({ ...doc, shapes: [...doc.shapes, deco(doc.nextId)], nextId: doc.nextId + 1 }, 1, [doc.nextId]);
  assert.equal(doc.groups!.length, 1);
  assert.ok(doc.shapes.every((s) => s.group === g));
});

test("a drawing on a face turns with the object (same turn, same pivot)", () => {
  const pl = facePlane(baseMeshOf(box), [0, 0, 1])!;
  const deco: ProfileShape = { ...box, id: 5, thickness: 0, plane: pl, profile: { outer: rectRing(0, 0, 4, 4), holes: [] } };
  const m = axisTurn([1, 0, 0], 1.1), pivot: V3 = [0, 0, 5];
  const b = rotateShapeBy(box, m, pivot) as ProfileShape, d = rotateShapeBy(deco, m, pivot) as ProfileShape;
  const lid = applyTurn(m, [0, 0, 1]), pl2 = facePlane(baseMeshOf(b), lid)!;
  assert.ok(dot(d.plane.n, pl2.n) > 0.9999);
  assert.ok(Math.abs(dot([d.plane.o[0] - pl2.o[0], d.plane.o[1] - pl2.o[1], d.plane.o[2] - pl2.o[2]], pl2.n)) < 1e-6);
});

test("a drawing is painted right after its object and hidden when its face turns away", async () => {
  const { placeDecals, decalAway } = await import("../editor/decals");
  // order far to near: the drawing (0) came before its object (1) by middles; another shape (2) in front stays last
  const items = [{ id: 7, on: 3, facing: [0, -1, 0] as V3 }, { id: 3 }, { id: 9 }];
  assert.deepEqual(placeDecals([0, 1, 2], items), [1, 0, 2]);
  assert.equal(decalAway(items[0], [0, 1, 0], new Set([3, 7])), false);    // face turned to the viewer
  assert.equal(decalAway(items[0], [0, -1, 0], new Set([3, 7])), true);    // turned away
  assert.equal(decalAway(items[1], [0, -1, 0], new Set([3, 7])), false);   // not a drawing
});

test("attach marks the drawings with the object they sit on", () => {
  const doc = attach({ shapes: [box, { ...box, id: 5, thickness: 0 }], nextId: 6 }, 1, [5]);
  assert.equal(doc.shapes.find((s) => s.id === 5)!.on, 1);
  assert.equal(doc.shapes.find((s) => s.id === 1)!.on, undefined);
});

test("the exported SVG paints a drawing over the tilted face it sits on, and drops it when the face turns away", async () => {
  const { filledSvg } = await import("../editor/filled-svg");
  const m = axisTurn(norm([1, 0.4, 0.2]), -1.2), pivot: V3 = [0, 0, 5];
  const thick = rotateShapeBy({ ...disc, id: 1, thickness: 6, fill: "#FF6D00" }, m, pivot) as ProfileShape;
  const lid = applyTurn(m, [0, 0, 1]), pl = facePlane(baseMeshOf(thick), lid)!;
  // a small white mark near the lid's edge, where sorting by middles put it under the disc
  const mark: ProfileShape = { ...box, id: 2, thickness: 0, fill: "#FFFFFF", plane: pl, profile: { outer: rectRing(0, -7, 4, 2), holes: [] } };
  const doc = attach({ shapes: [thick, mark], nextId: 3, look: { depth: "iso3", sweepPct: 0, shadow: false, shadowPct: 0, darkGround: false } }, 1, [2]);
  const svg = filledSvg(doc, "t", { az: 0, k: 0 }, true), white = svg.lastIndexOf('fill="#FFFFFF"'), orange = svg.lastIndexOf('fill="#FF6D00"');
  assert.ok(white > 0, "the mark is drawn");
  assert.ok(white > orange, "after the disc's faces");
  // turned so the lid faces away from the front camera: the mark is not drawn
  const back = axisTurn([1, 0, 0], Math.PI);
  const away = { ...doc, shapes: doc.shapes.map((s) => rotateShapeBy(s, back, pivot)) };
  assert.equal(filledSvg(away, "t", { az: 0, k: 0 }, true).includes('fill="#FFFFFF"'), false);
});

const tiltedPair = async () => {
  const m = axisTurn(norm([1, 0.4, 0.2]), -1.2), pivot: V3 = [0, 0, 5];
  const thick = rotateShapeBy({ ...disc, id: 1, thickness: 6, fill: "#FF6D00" }, m, pivot) as ProfileShape;
  const pl = facePlane(baseMeshOf(thick), applyTurn(m, [0, 0, 1]))!;
  const mark: ProfileShape = { ...box, id: 2, thickness: 0, fill: "#FFFFFF", plane: pl, profile: { outer: rectRing(0, -7, 4, 2), holes: [] } };
  return attach({ shapes: [thick, mark], nextId: 3, look: { depth: "iso3", sweepPct: 0, shadow: false, shadowPct: 0, darkGround: false } }, 1, [2]);
};
/** In the SVG: every white mark comes right after an orange face (its own disc), never before the disc it sits on. */
const marksOverDiscs = (svg: string) => {
  const fills = [...svg.matchAll(/fill="(#[0-9A-F]{6})"/gi)].map((x) => x[1].toUpperCase()).filter((f) => f === "#FFFFFF" || f === "#FF6D00");
  return fills.every((f, i) => f !== "#FFFFFF" || (i > 0 && fills[i - 1] === "#FF6D00"));
};

test("duplicating a decorated object: the copied mark sits on the copy (its on link follows)", async () => {
  const { addCopies } = await import("../editor/groups");
  const { filledSvg } = await import("../editor/filled-svg");
  const doc = await tiltedPair();
  const r = addCopies(doc, doc.shapes, (s) => s.kind === "profile" ? { ...s, plane: { ...s.plane, o: [s.plane.o[0] + 40, s.plane.o[1], s.plane.o[2]] } } : s);
  const [disc2, mark2] = r.ids.map((id) => r.doc.shapes.find((s) => s.id === id)!);
  assert.equal(mark2.on, disc2.id);
  const svg = filledSvg(r.doc, "t", { az: 0, k: 0 }, true), one = (filledSvg(doc, "t", { az: 0, k: 0 }, true).match(/fill="#FFFFFF"/gi) ?? []).length;
  assert.equal((svg.match(/fill="#FFFFFF"/gi) ?? []).length, 2 * one);
  assert.ok(marksOverDiscs(svg));
});

test("a repeated decorated object: each mark copy is painted over its own disc copy", async () => {
  const { filledSvg } = await import("../editor/filled-svg");
  const doc = await tiltedPair(), rep = { mode: "x" as const, count: 3, gap: 30, radius: 0 };
  const repeated = { ...doc, shapes: doc.shapes.map((s) => ({ ...s, repeats: [rep] })) };
  const svg = filledSvg(repeated as Doc, "t", { az: 0, k: 0 }, true), one = (filledSvg(doc, "t", { az: 0, k: 0 }, true).match(/fill="#FFFFFF"/gi) ?? []).length;
  assert.equal((svg.match(/fill="#FFFFFF"/gi) ?? []).length, 3 * one);
  assert.ok(marksOverDiscs(svg));
});

test("a mark whose object is gone is not hidden (it can still be seen and picked)", async () => {
  const { decalAway } = await import("../editor/decals");
  const it = { id: 2, on: 1, facing: [0, 1, 0] as V3 };
  assert.equal(decalAway(it, [0, 1, 0], new Set([1, 2])), true);
  assert.equal(decalAway(it, [0, 1, 0], new Set([2])), false);
});

// a masked picture pasted on a coin's face stayed on the floor, hidden under the coin.
import { layOnFace, readingOf } from "../editor/isolate";
import { clipsRound, makeClip } from "../editor/clips";
import { addCopies } from "../editor/groups";
import { cameraAt, VIEWS, type Shape } from "../editor/model";
import { decalAway, facingOf } from "../editor/decals";
const flatSq = (id: number, x: number, size: number, o: Partial<ProfileShape> = {}): ProfileShape => ({ id, kind: "profile", fill: "#5566AA", radius: 0, thickness: 0, profile: { outer: [[0, 0], [size, 0], [size, size], [0, size]], holes: [] }, plane: { o: [x, 30, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, ...o });
const pasteOn = (host: ProfileShape, outward: V3) => {
  const art = makeClip({ shapes: [host, flatSq(51, 200, 40, { image: { id: "im-a", w: 4, h: 4, axes: [1, -1] } }), flatSq(52, 210, 20)], nextId: 60 }, new Set([51, 52])) as Doc;
  const face = facePlane(baseMeshOf(host), outward)!, f = faceOn(outward), P = cameraAt(f.az, f.k, 1, [0, 0]).P, start = art.nextId, copied = art.shapes.filter((s) => s.id !== host.id);
  const lay = layOnFace(copied, face, readingOf(face, P), [copied[1]])!, r = addCopies(art, copied, lay);
  return { doc: attach(r.doc, host.id, r.ids, outward), ids: r.ids, face, P, start };
};
for (const [name, host, outward] of [["a floor coin's top", { ...box, id: 50, thickness: 8 }, [0, 0, 1]], ["its front side", { ...box, id: 50, thickness: 30 }, [0, 1, 0]]] as Array<[string, ProfileShape, V3]>)
  test(`a masked picture pasted on ${name} lies in its middle, upright, still masked, and is seen`, () => {
    const { doc, ids, face, P } = pasteOn(host, outward), at = (id: number) => doc.shapes.find((s) => s.id === id) as ProfileShape, [pic, mask] = ids.map(at);
    for (const s of [pic, mask]) { assert.ok(Math.abs(dot([s.plane.o[0] - face.o[0], s.plane.o[1] - face.o[1], s.plane.o[2] - face.o[2]], norm(outward))) < 1e-6); assert.equal(s.on, 50); }
    const corners = mask.profile.outer.map(([a, b]) => [0, 1, 2].map((k) => mask.plane.o[k] + a * mask.plane.u[k] + b * mask.plane.v[k])), mid = [0, 1, 2].map((k) => corners.reduce((t, c) => t + c[k], 0) / 4);
    mid.forEach((v, k) => assert.ok(Math.abs(v - face.o[k]) < 1e-6));
    const o = P(...pic.plane.o), u = P(pic.plane.o[0] + pic.plane.u[0], pic.plane.o[1] + pic.plane.u[1], pic.plane.o[2] + pic.plane.u[2]), v = P(pic.plane.o[0] + pic.plane.v[0], pic.plane.o[1] + pic.plane.v[1], pic.plane.o[2] + pic.plane.v[2]);
    assert.ok(u[0] - o[0] > 0.9 && v[1] - o[1] > 0.9, "right is right and up is up, as it was on the floor");
    assert.equal(clipsRound(doc, pic).length, 1); assert.equal(clipsRound(doc, pic)[0].clip, mask.id);
    assert.equal(decalAway({ id: pic.id, on: pic.on, facing: facingOf(pic) }, outward, new Set([50])), false);
    assert.equal(decalAway({ id: pic.id, on: pic.on, facing: facingOf(pic) }, [-outward[0], -outward[1], -outward[2]], new Set([50])), true);
  });

test("drawings join an object already in a group with their own clip group whole; what lies on the face already is not moved", () => {
  const host = { ...box, id: 50, thickness: 8 }, first = pasteOn(host, [0, 0, 1]), again = addCopies(first.doc, first.ids.map((i) => first.doc.shapes.find((s) => s.id === i)!), (s: Shape) => s);
  const two = attach(again.doc, 50, again.ids, [0, 0, 1]), clips = again.ids.map((i) => clipsRound(two, two.shapes.find((s) => s.id === i)!).length);
  assert.deepEqual(clips, [1, 1]);
  assert.equal(two.groups!.filter((g) => g.clip !== undefined).length, 3);        // the one copied from, and the two on the coin
  assert.equal(layOnFace(first.ids.map((i) => first.doc.shapes.find((s) => s.id === i)!), first.face, readingOf(first.face, first.P)), null);
  assert.ok(VIEWS.top);
});

test("a lid is seen turned as in the 2D view, whatever the sign of its zeros", () => {
  for (const n of [[0, 0, 1], [-0, -0, 1], [1e-9, -1e-9, 1]] as V3[]) assert.equal(faceOn(n).az, 0);
});
