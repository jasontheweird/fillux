import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj } from "../src/core/iso";
import { ellipseRing, rectRing, type Plane } from "../src/model/geom";
import { DEFAULT_LOOK, drawFilled, filledMarkup, sweep } from "../src/model/fill";
import { SHADE, TOKENS, sideTone, tones } from "../src/scene/fill-paint";
import { booleans3d } from "../editor/booleans";
import { meshOf, type ProfileShape } from "../editor/model";

const floor: Plane = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
let id = 1;
const solid = (outer: [number, number][], t: number, radius = 0): ProfileShape =>
  ({ id: id++, kind: "profile", profile: { outer, holes: [] }, plane: floor, thickness: t, radius });
const iso = () => { const C = Cam(45, Math.tan((30 * Math.PI) / 180), 2); return { C, P: proj(C) }; };
const front = () => { const C = Cam(0, 0, 2); return { C, P: proj(C) }; };
const one = (s: ProfileShape, look = DEFAULT_LOOK, cam = iso(), fill: string = TOKENS.orange) =>
  drawFilled(cam.P, cam.C, [meshOf(s)], [0], [fill], look);
const tonesOf = (s: ProfileShape) => new Set(one(s).parts[0].faces.map((f) => f.tone));

test("a side is its colour's own darker step, else 22 % darker; black stays black", () => {
  assert.equal(sideTone("#FF6D00"), SHADE["#FF6D00"]);
  assert.equal(sideTone("#000000"), "#000000");
  assert.equal(sideTone("#4089ED"), "#326BB9");
});

test("tones: the lid is the token, the left side the shade pair, the right one step darker", () => {
  const t = tones(TOKENS.orange);
  assert.deepEqual([t.top, t.left, t.right], ["#FF6D00", "#E05900", "#AF4500"]);
  assert.equal(tones("#123456").top, "#123456", "any picked colour is kept (colour picker)");
  assert.equal(tones("#abcdef").left, sideTone("#ABCDEF"), "its side is ~22 % darker in the same hue");
  assert.equal(tones("not a colour").top, TOKENS.orange, "something that is not a colour falls back to the default token");
});

test("a box in iso shows exactly a lid, a left side and a right side", () => {
  assert.deepEqual([...tonesOf(solid(rectRing(0, 0, 40, 40), 30))].sort(), ["left", "right", "top"]);
});

// the round side is one shape in one tone, no longer split into the two side tones
test("a cylinder's lid is the token and its round side is one tone, the half-shade", () => {
  const t = tonesOf(solid(ellipseRing(0, 0, 20, 20), 30));
  assert.deepEqual([...t].sort(), ["left", "top"]);
  assert.ok(!t.has("bottom"), "the base is turned away");
});

test("a rounded box's side is one face with its corners, no stray tones", () => {
  const t = tonesOf(solid(rectRing(0, 0, 40, 40), 30, 6));
  assert.deepEqual([...t].sort(), ["left", "top"]);
});

test("a booleaned solid (an L) is filled face by face, far faces first", () => {
  const r = booleans3d("unite", [solid(rectRing(20, 0, 40, 40), 30), solid(rectRing(20, 30, 40, 40), 30)], () => id++);
  assert.ok(Array.isArray(r));
  const { C, P } = iso(), faces = drawFilled(P, C, [meshOf(r[0])], [0], [TOKENS.blue], DEFAULT_LOOK).parts[0].faces;
  assert.ok(faces.length >= 3);
  assert.ok(faces.every((f) => /^M/.test(f.d) && f.fill.startsWith("#")));
});

test("front with a sweep: the front is one flat token and the sweep behind it is the shade pair", () => {
  const dr = one(solid(rectRing(0, 0, 40, 40), 30), { ...DEFAULT_LOOK, depth: "front25", sweepPct: 8 }, front());
  const p = dr.parts[0];
  assert.ok(p.sweep, "a sweep is drawn");
  assert.equal(p.sweep!.fill, "#E05900", "the sweep is the side wall: the shade pair");
  assert.ok(p.faces.length && p.faces.every((f) => f.fill === "#FF6D00" && f.tone === "front"));
});

test("the sweep of a square is one shape: square, moved square and the bands between", () => {
  const m = sweep([[[[0, 0], [10, 0], [10, 10], [0, 10]]]], 4, 4);
  assert.equal(m.length, 1, "one polygon");
  assert.equal(m[0].length, 1, "no holes");
  assert.equal(m[0][0].length, 7, "a hexagon (closing point repeated)");
});

test("the offset shadow is one path, black on light grounds and white on dark", () => {
  const s = solid(rectRing(0, 0, 40, 40), 30);
  const light = one(s, { ...DEFAULT_LOOK, shadow: true }).shadow!;
  assert.equal(light.fill, "#000000");
  assert.equal(light.d.match(/M/g)!.length, 1, "one union, not a copy per face");
  assert.equal(one(s, { ...DEFAULT_LOOK, shadow: true, darkGround: true }).shadow!.fill, "#FFFFFF");
  assert.equal(one(s).shadow, null, "off by default");
});

test("the markup has no outline: every stroke is its own fill colour", () => {
  const svg = filledMarkup(one(solid(rectRing(0, 0, 40, 40), 30), { ...DEFAULT_LOOK, shadow: true }), ["Box"]);
  const paths = [...svg.matchAll(/<path[^>]*fill="([^"]+)"[^>]*stroke="([^"]+)"/g)];
  assert.ok(paths.length >= 4);
  assert.ok(paths.every(([, f, s]) => f === s));
  assert.ok(!svg.includes('fill="none"'));
  assert.ok(svg.includes('id="Box top 1"') || svg.includes('id="Box top'), "faces named after the layer and the tone");
});

test("the file / Figma export is the filled drawing, with its document inside to open again", async () => {
  const { editableSvg, sceneOf } = await import("../editor/exports");
  const { docFromSvg } = await import("../editor/filled-svg");
  const doc = { shapes: [solid(rectRing(0, 0, 40, 40), 30)], nextId: 99, look: { ...DEFAULT_LOOK, shadow: true } };
  const svg = editableSvg(doc, sceneOf(doc, "t", "Test"));
  assert.ok(!svg.includes('fill="none" stroke'), "no line paths");
  assert.ok(svg.includes('id="shadow"'));
  assert.deepEqual(docFromSvg(svg)?.shapes.length, 1);
  assert.match(svg, /viewBox="-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+"/);
});
