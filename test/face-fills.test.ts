import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj, towardViewer } from "../src/core/iso";
import { drawFilled, DEFAULT_LOOK, pieceKeys } from "../src/model/fill";
import type { V3 } from "../src/model/geom";
import { samePiece, surfaceOf } from "../editor/face-pick";
import { filledSvg } from "../editor/filled-svg";
import { chartOf, hiddenPoint } from "../editor/cuts";
import { withCut } from "../editor/scissors";
import { cutSource } from "../editor/model";
import { baseMeshOf, type ProfileShape } from "../editor/model";
import { rotateShapeBy } from "../editor/rotate";
import { checkDoc } from "../editor/doc-check";

// a face picked with a click can take its own colour from the Fill box.
const box: ProfileShape = { id: 1, kind: "profile", fill: "#FF6D00", radius: 0, thickness: 40,
  profile: { outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } };

test("a face with its own colour is drawn in that colour, the others keep the shape's tones", () => {
  const C = Cam(45, Math.tan(Math.PI / 6), 1), P = proj(C), mesh = baseMeshOf(box);
  const plain = drawFilled(P, C, [mesh], [0], ["#FF6D00"], DEFAULT_LOOK);
  const own = drawFilled(P, C, [mesh], [0], ["#FF6D00"], DEFAULT_LOOK, [[{ n: [0, 0, 1], fill: "#4089ED" }]]);
  assert.ok(!plain.parts[0].faces.some((f) => f.fill === "#4089ED"));
  assert.ok(own.parts[0].faces.some((f) => f.fill === "#4089ED"));        // the lid, in its own colour
  assert.ok(own.parts[0].faces.some((f) => f.fill !== "#4089ED"));        // the sides keep their tones
});

test("turning a shape turns its face colours with it", () => {
  const turned = rotateShapeBy({ ...box, faceFills: [{ n: [0, 0, 1], fill: "#4089ED" }] }, [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [0, 0, 0]);
  assert.deepEqual(turned.faceFills?.[0].n.map((v) => Math.round(v)), turned.kind === "profile" ? turned.plane.n.map((v) => Math.round(v)) : []);
});

test("the document check takes #RRGGBB face colours and refuses others", () => {
  const doc = (fill: string) => ({ nextId: 2, shapes: [{ ...box, faceFills: [{ n: [0, 0, 1] as [number, number, number], fill }] }] });
  assert.deepEqual(checkDoc(doc("#4089ED")), []);
  assert.ok(!checkDoc(doc("#123456")).some((m) => m.includes("faceFills")));
  assert.ok(checkDoc(doc("blue")).some((m) => m.includes("faceFills")));
});

// a side of a rounded solid is one piece: it takes one colour or gradient, corners included, and an outline.
const C = Cam(45, Math.tan(Math.PI / 6), 1), P = proj(C);
const whole: ProfileShape = { id: 1, kind: "profile", fill: "#FF6FB5", radius: 24, thickness: 24, profile: { outer: [[0, 0], [120, 0], [120, 120], [0, 120]], holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } };
// cut where its front corner is (and, by itself, opposite): a left and a right part
const front = chartOf(cutSource(whole)).marks.map((m) => m.x).map((x) => ({ x, d: withCut(whole, { on: "r0.0", a: [x, 0], b: [x, 1], open: hiddenPoint(chartOf(cutSource(whole)), "r0.0", towardViewer(C)) })! })).find(({ d }) => drawFilled(P, C, [baseMeshOf(d)], [0], [d.fill!], DEFAULT_LOOK).parts[0].faces.length === 3 && new Set(drawFilled(P, C, [baseMeshOf(d)], [0], [d.fill!], DEFAULT_LOOK).parts[0].faces.map((f) => f.tone)).size === 3)!;
const tile = front.d;
const G1 = { angle: 0, stops: [{ at: 0, color: "#B04BFF" }, { at: 1, color: "#6A4DFF" }] };
const draw = (s: ProfileShape) => drawFilled(P, C, [baseMeshOf(s)], [0], [s.fill!], DEFAULT_LOOK, [s.faceFills], [s.gradient]).parts[0].faces;
const count = (d: string) => (d.match(/M/g) ?? []).length;

test("a rounded tile cut at its front corner is three shapes, and colouring one part keeps it at three", () => {
  assert.equal(draw(tile).length, 3);
  const faces = draw({ ...tile, faceFills: [{ n: [1, 0, 0], fill: "#B04BFF", gradient: G1 }] });
  assert.equal(faces.length, 3); assert.ok(faces.every((f) => count(f.d) === 1));
  const own = faces.filter((f) => f.gradient);
  assert.equal(own.length, 1);
  assert.deepEqual(own[0].gradient, G1);                                        // as made, not shaded
  assert.ok(own[0].gradientBox![2] - own[0].gradientBox![0] < 120);             // across that side, not the whole object
});

test("three sides, three gradients, still three shapes after turning", () => {
  const g = (c: string) => ({ angle: 0, stops: [{ at: 0, color: c }, { at: 1, color: "#000000" }] });
  const s = { ...tile, faceFills: [{ n: [0, 0, 1] as V3, fill: "#AA0000", gradient: g("#AA0000") }, { n: [1, 0, 0] as V3, fill: "#00AA00", gradient: g("#00AA00") }, { n: [0, 1, 0] as V3, fill: "#0000AA", gradient: g("#0000AA") }] };
  for (const a of [0, 0.3, -0.4]) {
    const faces = draw(rotateShapeBy(s, [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]], [0, 0, 0]) as ProfileShape);
    assert.equal(faces.length, 3); assert.equal(new Set(faces.map((f) => f.gradient!.stops[0].color)).size, 3);
  }
});

test("picking: the side under the pointer is one piece with its corners, its neighbours are others", () => {
  const m = baseMeshOf(tile), keys = pieceKeys(P, C, m), toward = towardViewer(C);
  assert.equal(new Set(m.faces.flatMap((f, i) => (f.n[0] * toward[0] + f.n[1] * toward[1] + f.n[2] * toward[2] > 1e-6 ? [keys[i]] : []))).size, 3);
  assert.ok(samePiece(m, keys, { n: [1, 0, 0] }, { n: m.faces.find((f) => f.n[0] > 0.8 && f.n[0] < 0.97 && f.n[1] < 0)!.n }));
  assert.ok(!samePiece(m, keys, { n: [1, 0, 0] }, { n: [0, 1, 0] }));
});

test("a solid's outline goes to Figma around each side; an open path and a solid without a stroke get none", () => {
  const svg = filledSvg({ shapes: [{ ...tile, stroke: { width: 0.5, fill: "#0B0A12" } }], nextId: 2 }, "t");
  assert.equal((svg.replace(/<metadata[\s\S]*?<\/metadata>/, "").match(/stroke="#0B0A12" stroke-width="2"/g) ?? []).length, 3);
  assert.ok(!filledSvg({ shapes: [tile], nextId: 2 }, "t").replace(/<metadata[\s\S]*?<\/metadata>/, "").includes("#0B0A12"));
});

test("a side's gradient is checked when a document opens", () => {
  const doc = (gradient: unknown) => ({ nextId: 2, shapes: [{ ...tile, faceFills: [{ n: [1, 0, 0] as V3, fill: "#123456", gradient: gradient as never }] }] });
  assert.ok(!checkDoc(doc(G1)).length); assert.ok(checkDoc(doc({ angle: 0, stops: [] })).some((m) => m.includes("faceFills")));
});

test("the picked side lights up as one outline, corners included", () => {
  const m = baseMeshOf(tile), pick = surfaceOf(m, { n: [1, 0, 0] }, P, towardViewer(C), pieceKeys(P, C, m));
  assert.equal(pick!.length, 1);
});
