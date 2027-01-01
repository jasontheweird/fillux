import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj } from "../src/core/iso";
import { DEFAULT_LOOK, drawFilled, filledMarkup } from "../src/model/fill";
import { cleanGradient, colourAt, gradientEnds, GRADIENT_PRESETS, toneGradient } from "../src/scene/gradient";
import { tones } from "../src/scene/fill-paint";
import { baseMeshOf, VIEWS, type ProfileShape } from "../editor/model";
import { filledSvg } from "../editor/filled-svg";
import { checkDoc } from "../editor/doc-check";

// gradient fills in the Fill box, each face's stops shaded by its tone.
const g = { angle: 60, stops: [{ at: 0, color: "#FF7A45" }, { at: 1, color: "#3D6BFF" }] };
const box: ProfileShape = { id: 1, kind: "profile", fill: "#FF6D00", radius: 0, thickness: 30, gradient: g,
  profile: { outer: [[0, 0], [60, 0], [60, 60], [0, 60]], holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } };

test("cleanGradient sorts and clamps stops, upper-cases colours, needs two stops", () => {
  assert.deepEqual(cleanGradient({ angle: 370, stops: [{ at: 1.4, color: "#3d6bff" }, { at: -1, color: "#ff7a45" }] }),
    { angle: 10, stops: [{ at: 0, color: "#FF7A45" }, { at: 1, color: "#3D6BFF" }] });
  assert.equal(cleanGradient({ angle: 0, stops: [{ at: 0, color: "#FFFFFF" }] }), null);
  assert.equal(cleanGradient({ angle: 0, stops: [{ at: 0, color: "red" }, { at: 1, color: "#000000" }] }), null);
  assert.equal(cleanGradient(null), null);
});

test("colourAt blends between stops; ends hold their colour", () => {
  const bw = { angle: 0, stops: [{ at: 0, color: "#000000" }, { at: 1, color: "#FFFFFF" }] };
  assert.equal(colourAt(bw, 0.5), "#808080");
  assert.equal(colourAt(bw, -1), "#000000");
  assert.equal(colourAt(bw, 2), "#FFFFFF");
});

test("0° runs left to right, 90° bottom to top", () => {
  assert.deepEqual(gradientEnds({ angle: 0 }), [0, 0.5, 1, 0.5]);
  assert.deepEqual(gradientEnds({ angle: 90 }), [0.5, 1, 0.5, 0]);
});

test("each face of a gradient solid gets the gradient in its own tone", () => {
  const C = Cam(VIEWS.iso.az, VIEWS.iso.k, 1), P = proj(C);
  const faces = drawFilled(P, C, [baseMeshOf(box)], [0], ["#FF6D00"], DEFAULT_LOOK, [], [g]).parts[0].faces;
  for (const f of faces) assert.deepEqual(f.gradient, toneGradient(g, f.tone));
  const left = faces.find((f) => f.tone === "left")!;
  assert.equal(left.gradient!.stops[0].color, tones("#FF7A45").left);
});

test("the export defines each gradient and the faces use it", () => {
  const svg = filledSvg({ shapes: [box], nextId: 2 }, "t").split("</metadata>")[1];
  assert.match(svg, /<defs><linearGradient id="fill-1"/);
  assert.match(svg, /fill="url\(#fill-1\)"/);
  assert.equal((svg.match(/<linearGradient/g) ?? []).length, 3, "lid, left and right");
  assert.equal((svg.match(/gradientUnits="userSpaceOnUse"/g) ?? []).length, 3, "one box for the whole object: no step at the seams");
  assert.equal(filledMarkup({ shadow: null, parts: [], box: null }), "", "no gradients, no defs");
});

test("a document with a broken gradient is refused, a good one passes", () => {
  assert.deepEqual(checkDoc({ shapes: [box], nextId: 2 }), []);
  assert.ok(checkDoc({ shapes: [{ ...box, gradient: { angle: 0, stops: [] } as never }], nextId: 2 }).some((m) => m.includes("gradient")));
});

test("the presets are all usable gradients", () => {
  for (const p of GRADIENT_PRESETS) assert.deepEqual(cleanGradient(p), p);
});
