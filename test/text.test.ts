import { test } from "node:test";
import assert from "node:assert/strict";
import opentype from "opentype.js";
import { contoursOf, contoursOfPath, glyphProfiles, opentypeOutline, profilesOf } from "../editor/text";
import { onAxes, withGlyphs, type TextShape } from "../editor/type-tool";
import { baseMeshOf, PX_PER_UNIT } from "../editor/model";
import type { V2 } from "../src/model/geom";

// Type as in Illustrator, with fonts the user already has (nothing packed in); glyphs become outlines.
const square = (x: number, y: number, s: number): V2[] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];

test("SVG path data from Figma or a font becomes closed contours (curves cut into straight pieces)", () => {
  const cs = contoursOfPath("M0 0L10 0L10 10L0 10Z M20 0 Q 25 10 30 0 Z");
  assert.equal(cs.length, 2);
  assert.equal(cs[0].length, 4);
  assert.ok(cs[1].length > 4);                                                  // the curve gave more points
});

test("an O is one shape with a hole; a separate dot is its own shape", () => {
  const ps = profilesOf([square(0, 0, 10), square(3, 3, 4), square(20, 0, 2)]);
  assert.equal(ps.length, 2);
  assert.equal(ps.find((p) => p.outer[0][0] === 0)!.holes.length, 1);
  assert.equal(ps.find((p) => p.outer[0][0] === 20)!.holes.length, 0);
});

test("a hole's island (a ring inside an O's hole) is a shape again", () => {
  assert.equal(profilesOf([square(0, 0, 20), square(2, 2, 16), square(6, 6, 8)]).length, 2);
});

test("glyph outlines in px (y down) become plane units (y up)", () => {
  const [g] = glyphProfiles([square(0, 0, 40)], PX_PER_UNIT);
  assert.deepEqual(g.outer[2], [10, -10]);
});

test("a font's text: two lines one under the other", () => {
  const box = new opentype.Path(); box.moveTo(0, 0); box.lineTo(500, 0); box.lineTo(500, 700); box.lineTo(0, 700); box.close();
  const glyphs = [new opentype.Glyph({ name: ".notdef", unicode: 0, advanceWidth: 600, path: new opentype.Path() }), new opentype.Glyph({ name: "A", unicode: 65, advanceWidth: 600, path: box })];
  const font = opentype.parse(new opentype.Font({ familyName: "Test", styleName: "Regular", unitsPerEm: 1000, ascender: 800, descender: -200, glyphs }).toArrayBuffer());   // as from a file
  const cs = contoursOf(opentypeOutline(font, "AA\nA", 100));
  assert.equal(cs.length, 3);
  const ys = cs.map((c) => Math.min(...c.map((p) => p[1])));
  assert.ok(ys[2] > ys[0] + 100);                                               // the second line lies lower
});

test("a text shape is its glyphs: flat, two sides each; with thickness, solids", () => {
  const gs = onAxes(glyphProfiles([square(0, 0, 40), square(60, 0, 40)], PX_PER_UNIT));
  const s: TextShape = { id: 1, kind: "profile", profile: gs[0], plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 0, radius: 0, fill: "#000", glyphs: [], text: { content: "", font: "Test Regular", size: 40 } };
  const t = withGlyphs(s, { ...s.text, content: "ab" }, gs);
  assert.equal(baseMeshOf(t).faces.length, 4);
  assert.equal(baseMeshOf({ ...t, thickness: 5 }).faces.length, 12);
});

test("a text that reads mirrored on its plane is flipped by its axes", () => {
  const [g] = onAxes(glyphProfiles([square(0, 0, 40)], PX_PER_UNIT), [-1, 1]);
  assert.ok(g.outer.every((p) => p[0] <= 0));
});
