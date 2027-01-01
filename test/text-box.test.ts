import { test } from "node:test";
import assert from "node:assert/strict";
import opentype from "opentype.js";
import { contoursOf, glyphProfiles, opentypeOutline, wrapLines, type TextInfo } from "../editor/text";
import { onAxes, withGlyphs } from "../editor/type-tool";
import { caretOf, dragHandle, inBox, onPlane, sizeOf, textHandles, type Axes, type TextShape } from "../editor/text-box";
import { byLetter, lettersOf, ringsOf, withLetters } from "../editor/text-outlines";
import { checkDoc } from "../editor/doc-check";
import { baseMeshOf, planePoint, PX_PER_UNIT, type ProfileShape } from "../editor/model";
import type { Projector } from "../src/core/iso";
import type { V2 } from "../src/model/geom";

// a text is a box that scales as an object; only Create Outlines makes it shapes, one per letter.
const P = ((x: number, y: number) => [x * 4, -y * 4, 0]) as unknown as Projector;       // seen from above, 1 px of text = 1 px
const bar = (...boxes: Array<[number, number, number, number]>) => { const p = new opentype.Path(); for (const [x0, y0, x1, y1] of boxes) { p.moveTo(x0, y0); p.lineTo(x1, y0); p.curveTo(x1 + 20, y0, x1 + 20, y1, x1, y1); p.lineTo(x0, y1); p.close(); } return p; };
const glyph = (c: string, path: opentype.Path) => new opentype.Glyph({ name: c === " " ? "space" : c, unicode: c.charCodeAt(0), advanceWidth: 600, path });
const font = opentype.parse(new opentype.Font({ familyName: "T", styleName: "Regular", unitsPerEm: 1000, ascender: 800, descender: -200,
  glyphs: [new opentype.Glyph({ name: ".notdef", unicode: 0, advanceWidth: 600, path: new opentype.Path() }), glyph(" ", new opentype.Path()), glyph("l", bar([100, 0, 300, 700])), glyph("i", bar([100, 0, 300, 500], [100, 600, 300, 700])), glyph("w", bar([0, 0, 560, 400]))] }).toArrayBuffer());
function text(content: string, t: Partial<TextInfo> = {}, axes: Axes = [1, 1]): TextShape {
  const info: TextInfo = { content, font: "T Regular", size: 100, axes, ...t }, o = opentypeOutline(font, content, info.size, info.area?.w);
  const s: TextShape = { id: 1, kind: "profile", profile: { outer: [], holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 0, radius: 0, fill: "#FF6D00", text: info };
  return withGlyphs(s, { ...info, box: { w: o.w, h: o.h } }, onAxes(glyphProfiles(contoursOf(o), PX_PER_UNIT), [axes[0] * (info.stretch ?? 1), axes[1]]));
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${a} / ${b}`);

test("lines break at the area's width: at spaces, and inside a word only when it is wider than a line", () => {
  const wide = (s: string) => s.length;
  assert.deepEqual(wrapLines("aa bb cc", 5, wide).map((l) => l.trim()), ["aa bb", "cc"]);
  assert.deepEqual(wrapLines("abcdefg h", 3, wide).map((l) => l.trim()), ["abc", "def", "g h"]);
  assert.deepEqual(wrapLines("a\n\nb", 9, wide), ["a", "", "b"]);
  assert.equal(opentypeOutline(font, "ll ll ll", 100, 320).h, 240);
});

test("a point text scales with its handles: the far corner stays, the size follows, Shift keeps the proportions", () => {
  const s = text("ll");
  assert.deepEqual(sizeOf(s), { w: 120, h: 120 });
  assert.deepEqual(textHandles(s, P).map((h) => h.at.map((v) => Math.round(v) + 0)), [[0, 0], [60, 0], [120, 0], [120, 60], [120, 120], [60, 120], [0, 120], [0, 60]]);
  const big = dragHandle(s, [1, 1], [120, 120], false, false);
  near(big.text.size, 200); near(big.text.stretch!, 1); assert.deepEqual(big.plane.o, s.plane.o); near(big.glyphs![0].outer[0][0], s.glyphs![0].outer[0][0] * 2);
  const wide = dragHandle(s, [1, 0], [120, 0], false, false);
  near(wide.text.size, 100); near(wide.text.stretch!, 2); near(sizeOf(wide).w, 240); near(sizeOf(wide).h, 120);
  const keep = dragHandle(s, [1, 1], [120, 0], true, false);
  near(keep.text.stretch!, 1); near(keep.text.size, 150);
  const left = dragHandle(s, [-1, -1], [-120, -120], false, false), corner = textHandles(left, P)[4].at;
  near(corner[0], 120); near(corner[1], 120);
  const mid = dragHandle(s, [1, 1], [60, 60], false, true), hs = textHandles(mid, P);
  near((hs[0].at[0] + hs[4].at[0]) / 2, 60);
  assert.ok(dragHandle(s, [1, 1], [-999, -999], false, false).text.size > 0);
  // laid out again at its new size it is the same drawing
  const again = text("ll", { size: 200, stretch: 2 }), by = dragHandle(s, [1, 1], [360, 120], false, false);
  again.glyphs!.forEach((g, i) => g.outer.forEach((q, k) => { assert.ok(Math.abs(q[0] - by.glyphs![i].outer[k][0]) < 0.02 && Math.abs(q[1] - by.glyphs![i].outer[k][1]) < 0.02); }));
});

test("an area keeps its type size and takes the new width; a text read mirrored on its plane scales the same way", () => {
  const s = text("ll ll", { area: { w: 200, h: 300 } }), a = dragHandle(s, [1, 1], [100, -100], false, false);
  near(a.text.area!.w, 300); near(a.text.area!.h, 200); assert.equal(a.text.size, 100);
  assert.deepEqual(sizeOf(text("ll ll ll ll", { area: { w: 130, h: 10 } })).h, 480);      // the words never leave the box
  const m = text("ll", {}, [-1, 1]), b = dragHandle(m, [1, 1], [120, 120], false, false);
  near(b.text.size, 200); assert.ok(b.glyphs![0].outer.every((q) => q[0] <= 0));
});

test("the typing mark stands after the last letter; the box is hit between letters too", () => {
  const s = text("ll"), [top, foot] = caretOf(s);
  assert.ok(top[0] > 90 && top[0] < 125 && foot[1] > top[1]);
  assert.equal(caretOf(text("ll\n"))[0][0], 0); assert.ok(caretOf(text("ll\n"))[0][1] > 120);
  assert.equal(inBox(s, P, [45, 10]), true); assert.equal(inBox(s, P, [130, 10]), false);
});

const outline = (s: TextShape) => {
  const t = s.text, whole = opentypeOutline(font, t.content, t.size, t.area?.w);
  return byLetter(ringsOf(whole), t.content, t.size, new Map(lettersOf(t.content).map((c) => [c, ringsOf(opentypeOutline(font, c, t.size))])));
};
test("Create Outlines: one object per letter in place, curves kept; a letter of two pieces is a group; the look carries over", () => {
  const s: TextShape = { ...text("li w", { stretch: 1.5 }), thickness: 8, group: 7 }, doc = { shapes: [s], nextId: 10, groups: [{ id: 7 }] };
  const { doc: d, ids } = withLetters(doc, s, outline(s)), shapes = d.shapes as ProfileShape[];
  assert.deepEqual(shapes.map((q) => q.name), ["l", "i", "i", "w"]); assert.deepEqual(ids, shapes.map((q) => q.id));
  assert.ok(shapes.every((q) => !q.text && !q.glyphs && q.thickness === 8 && q.fill === "#FF6D00" && q.path!.outer.anchors.some((a) => a.in || a.out)));
  assert.equal(shapes[1].group, shapes[2].group); assert.equal(d.groups!.find((g) => g.id === shapes[1].group)!.parent, 7); assert.equal(shapes[0].group, 7);
  assert.deepEqual(checkDoc(d), []);
  const box = (q: ProfileShape) => { const pts = baseMeshOf(q).faces.flatMap((f) => f.outer), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; };
  const was = box(s), all = shapes.map(box), now = [Math.min(...all.map((b) => b[0])), Math.max(...all.map((b) => b[1])), Math.min(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3]))];
  was.forEach((v, i) => assert.ok(Math.abs(v - now[i]) < 0.05, `${was} / ${now}`));
});

test("letters the outlines do not match one by one are told apart by what stands above what", () => {
  const s = text("ii"), rings = ringsOf(opentypeOutline(font, "ii", 100)), got = byLetter(rings, "ii", 100, new Map([["i", rings.slice(0, 1)]]));
  assert.deepEqual(got.map((l) => l.pieces.length), [2, 2]); assert.ok(s.glyphs!.length === 4);
  assert.deepEqual(lettersOf("Việt N"), ["V", "i", "ệ", "t", "N"]);
});

test("a text point on its plane and on screen agree", () => {
  const s = text("l"), q = P(...planePoint(s.plane, onPlane(s.text, [30, 40] as V2)));
  near(q[0], 30); near(q[1], 40);
});

test("Cmd: an area and its type scale together, in proportion, with the same lines", () => {
  const s = text("ll ll ll", { area: { w: 320, h: 300 } });
  for (const h of [[1, 1], [1, 0], [-1, -1]] as const) {
    const b = dragHandle(s, [...h], [h[0] * 320, h[1] * 300], false, false, true);
    near(b.text.size, 200); near(b.text.area!.w, 640); near(b.text.area!.h, 600); near(b.text.stretch!, 1); near(b.text.box!.h, s.text.box!.h * 2);
    const again = text("ll ll ll", { size: b.text.size, area: b.text.area });
    assert.equal(again.glyphs!.length, b.glyphs!.length);
    again.glyphs!.forEach((g, i) => g.outer.forEach((q, k) => assert.ok(Math.hypot(q[0] - b.glyphs![i].outer[k][0], q[1] - b.glyphs![i].outer[k][1]) < 0.02)));
  }
  assert.equal(dragHandle(s, [1, 1], [320, 300], false, false).text.size, 100);
});
