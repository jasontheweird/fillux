import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj } from "../src/core/iso";
import { DEFAULT_LOOK, drawFilled } from "../src/model/fill";
import { baseMeshOf, VIEWS, type ProfileShape } from "../editor/model";
import { exportCamera, filledSvg } from "../editor/filled-svg";

// a cylinder's round wall is one shape in one colour, not a light half and a dark half.
const C = Cam(VIEWS.iso.az, VIEWS.iso.k, 1), P = proj(C);
const floor = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } as ProfileShape["plane"];
const square = { outer: [[0, 0], [100, 0], [100, 100], [0, 100]] as [number, number][], holes: [] };
const solid = (radius: number): ProfileShape => ({ id: 1, kind: "profile", fill: "#FF6D00", radius, thickness: 30, profile: square, plane: floor });

test("in iso, a cylinder is its lid and one wall: the wall one shape in the half-shade", () => {
  const dr = drawFilled(P, C, [baseMeshOf(solid(50))], [0], ["#FF6D00"], DEFAULT_LOOK);
  const tones = dr.parts[0].faces.map((f) => f.tone).sort();
  assert.deepEqual(tones, ["left", "top"]);
  assert.equal((dr.parts[0].faces.find((f) => f.tone === "left")!.d.match(/M/g) ?? []).length, 1);   // one outline, not pieces
});

// the light no longer splits a rounded side in two; the Scissors do (cuts.test.ts).
test("a box with rounded corners is its lid and one side", () => {
  const dr = drawFilled(P, C, [baseMeshOf(solid(12))], [0], ["#FF6D00"], DEFAULT_LOOK);
  const tones = new Set(dr.parts[0].faces.map((f) => f.tone));
  assert.equal(dr.parts[0].faces.length, 2); assert.equal(tones.size, 2);
});

test("a sharp box keeps three tones", () => {
  const dr = drawFilled(P, C, [baseMeshOf(solid(0))], [0], ["#FF6D00"], DEFAULT_LOOK);
  assert.deepEqual(new Set(dr.parts[0].faces.map((f) => f.tone)), new Set(["top", "left", "right"]));
});

// an object goes out the way it is seen: drawn in 2D (Front) it is placed flat, in Iso 30° as iso.
test("the export follows the facing it is given, Iso 30° without one", () => {
  assert.equal(exportCamera(DEFAULT_LOOK, { az: 0, k: 0 }).C.az, 0);
  assert.equal(exportCamera(DEFAULT_LOOK, { az: 0, k: 0 }).C.k, 0);
  assert.equal(exportCamera(DEFAULT_LOOK).C.k, VIEWS.iso.k);
});

test("a flat shape drawn on the front wall exports as itself from the front, squashed from iso", () => {
  const wall = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] } as ProfileShape["plane"];
  const doc = { shapes: [{ ...solid(0), thickness: 0, plane: wall }], nextId: 2 };
  const vb = (svg: string) => svg.match(/viewBox="([^"]+)"/)![1].split(" ").map(Number);
  const [, , w, h] = vb(filledSvg(doc, "t", { az: 0, k: 0 }));
  assert.ok(Math.abs(w - h) < 1, `front export of a square is square (${w}×${h})`);
  const [, , wi, hi] = vb(filledSvg(doc, "t"));
  assert.ok(Math.abs(wi - hi) > 5, "the iso export of the same square is not");
});

// a cylinder lying on its side, or turned any way, still had its round side split in two.
import { rotateShapeBy } from "../editor/rotate";
const roundWall = (s: ProfileShape) => {
  const dr = drawFilled(P, C, [baseMeshOf(s)], [0], ["#FF6D00"], DEFAULT_LOOK), faces = dr.parts[0].faces;
  return { faces, tones: faces.map((f) => f.tone) };
};

test("a cylinder lying on its side: the round side is one shape, apart from its lid's tone", () => {
  const wall = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] } as ProfileShape["plane"];
  const { faces, tones } = roundWall({ ...solid(50), plane: wall });
  assert.equal(faces.length, 2, `lid + one round side (${tones.join(", ")})`);
  assert.notEqual(tones[0], tones[1]);
});

test("a cylinder turned every way still shows one round side", () => {
  const a = (35 * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const tipped = rotateShapeBy(solid(50), [[c, 0, s], [0, 1, 0], [-s, 0, c]], [50, 50, 15]) as ProfileShape;
  const b = (50 * Math.PI) / 180, cb = Math.cos(b), sb = Math.sin(b);
  const turned = rotateShapeBy(tipped, [[1, 0, 0], [0, cb, -sb], [0, sb, cb]], [50, 50, 15]) as ProfileShape;
  for (const shape of [tipped, turned]) {
    const { faces, tones } = roundWall(shape);
    assert.equal(faces.length, 2, `lid + one round side (${tones.join(", ")})`);
  }
});

test("a ball is not a round side: it keeps more than one tone", () => {
  const ball = { ...solid(50), ball: true };
  assert.ok(new Set(roundWall(ball).tones).size >= 2);
});
