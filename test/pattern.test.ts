import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj } from "../src/core/iso";
import { DEFAULT_LOOK, drawFilled } from "../src/model/fill";
import { artOf, cleanArt, type Art } from "../src/scene/pattern-art";
import { cleanPattern, inkOver, MAX_MARKS, PATTERN_KINDS, type Ink, type Pattern } from "../src/scene/pattern";
import { tones } from "../src/scene/fill-paint";
import { chartFor } from "../src/model/pattern-wrap";
import { extrudeProfile, type V3 } from "../src/model/geom";
import { baseMeshOf, meshOf, VIEWS, type Doc, type MeshShape, type ProfileShape, type Shape } from "../editor/model";
import { patternFrames, patternUse } from "../editor/pattern-frames";
import { rotateShape, trackballTurn } from "../editor/rotate";
import { docFromSvg, filledSvg } from "../editor/filled-svg";
import { booleansAuto } from "../editor/booleans";
import { checkDoc } from "../editor/doc-check";

// pattern fills on the sides of solids.
const dots: Pattern = { kind: "dots", color: "#FFDE23", size: 8, angle: 0 };
const box: ProfileShape = { id: 1, kind: "profile", fill: "#8C4AF3", radius: 0, thickness: 40, pattern: dots,
  profile: { outer: [[0, 0], [60, 0], [60, 60], [0, 60]], holes: [] }, plane: { o: [5, 7, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } };
const mesh: MeshShape = { id: 1, kind: "mesh", mesh: extrudeProfile(box.profile, box.plane, 40, 0), offset: [0, 0, 0], fill: "#8C4AF3", pattern: dots };
const all = (i: Ink) => ({ curves: i.layers.flatMap((l) => l.curves), cut: i.layers.flatMap((l) => l.cut) });
const square = [[[[0, 0], [40, 0], [40, 30], [0, 30]]]] as [number, number][][][];
const facesOf = (s: Shape, az = VIEWS.iso.az, k = VIEWS.iso.k) => { const C = Cam(az, k, 4), P = proj(C); return drawFilled(P, C, [meshOf(s)], [0], [s.fill!], DEFAULT_LOOK, [s.faceFills], [s.gradient], [patternUse(s)]).parts[0].faces; };
const doc = (s: Shape): Doc => ({ nextId: 9, shapes: [s] });
const nums = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
const near = (a: string, b: string, by = 0.05) => { const x = nums(a), y = nums(b); assert.equal(x.length, y.length); x.forEach((v, i) => assert.ok(Math.abs(v - y[i]) < by, `${v} and ${y[i]}`)); };

test("cleanPattern keeps what is usable and refuses the rest", () => {
  assert.deepEqual(cleanPattern({ kind: "dots", color: "#ffde23", size: 500, angle: -90 }), { kind: "dots", color: "#FFDE23", size: 100, angle: 270 });
  for (const bad of [null, { ...dots, kind: "waves" }, { ...dots, color: "yellow" }, { ...dots, size: 0 }, { ...dots, size: "8" }]) assert.equal(cleanPattern(bad), null);
});

test("every kind stays inside its region, at any angle, with whole marks and cut ones", () => {
  for (const kind of PATTERN_KINDS) for (const angle of [0, 30, 135]) {
    const ink = all(inkOver(square, { ...dots, kind, angle, size: 3 }));
    const pts = [...ink.curves.flat(2), ...ink.cut.flat(2)];
    assert.ok(pts.length > 0);
    assert.ok(pts.every(([x, y]) => x > -0.2 && x < 40.2 && y > -0.2 && y < 30.2), `${kind} ${angle}`);
    if (kind !== "stripes") assert.ok(ink.curves.length > 0 && ink.cut.length > 0);
  }
});

test("a hole in the region stays clear", () => {
  const holed = [[square[0][0], [[10, 5], [30, 5], [30, 25], [10, 25]]]] as [number, number][][][];
  const ink = all(inkOver(holed, { ...dots, size: 4 }));
  assert.ok([...ink.curves.flat(2), ...ink.cut.flat(2)].every(([x, y]) => !(x > 10.1 && x < 29.9 && y > 5.1 && y < 24.9)));
});

test("too many marks: they are drawn larger, and it says so", () => {
  const ink = inkOver([[[[0, 0], [2000, 0], [2000, 2000], [0, 2000]]]], { ...dots, size: 1 });
  assert.ok(ink.capped && all(ink).curves.length <= MAX_MARKS * 1.05);
  assert.ok(!inkOver(square, dots).capped);
});

test("each side of a solid takes the marks in its own tone, over its fill", () => {
  const faces = facesOf(box);
  assert.equal(faces.length, 3);
  for (const f of faces) { assert.equal(f.pattern?.marks[0].color, tones(dots.color)[f.tone]); assert.equal(f.fill, tones(box.fill!)[f.tone]); }
});

test("a side's own pattern is on that side alone, in its own colour; a side with only a colour has none", () => {
  const own = facesOf({ ...box, pattern: undefined, faceFills: [{ n: [0, 0, 1], fill: "#FFFFFF", pattern: dots }] });
  assert.deepEqual(own.map((f) => f.pattern?.marks[0].color).filter(Boolean), [dots.color]);
  const plain = facesOf({ ...box, faceFills: [{ n: [0, 0, 1], fill: "#FFFFFF" }] });
  assert.equal(plain.filter((f) => f.pattern).length, 2);
});

test("the marks hold to the solid: turning it, or moving it, carries them along", () => {
  for (const s of [box, mesh] as Shape[]) {
    // a full turn in uneven steps ends as it began; a quarter turn seen from a quarter further round looks the same
    const round = [0.4, 1.1, 2 * Math.PI - 1.5].reduce<Shape>((q, t) => rotateShape(q, 2, t, [20, 30, 0]), s);
    facesOf(s).forEach((f, i) => near(f.pattern!.marks[0].d, facesOf(round)[i].pattern!.marks[0].d));
    const tipped = rotateShape(s, 0, 0.5, [0, 0, 0]), marks = (q: Shape) => facesOf(q).map((f) => (f.pattern!.marks[0].d.match(/M/g) ?? []).length).sort();
    assert.deepEqual(marks(tipped), marks(s));
  }
});

test("a free turn keeps a solid's own directions square", () => {
  const C = Cam(45, 0.5, 4), P = proj(C), m = trackballTurn(P, [0.6, -0.6, 0.5], [0, 0, 0], [0, 0], [30, 20]);
  assert.equal(m.length, 3);
  const t = rotateShape(rotateShape(mesh, 0, 0.7, [0, 0, 0]), 1, 0.3, [0, 0, 0]) as MeshShape;
  const d = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  assert.ok(Math.abs(d(t.axes![0], t.axes![1])) < 1e-9 && Math.abs(d(t.axes![2], t.axes![2]) - 1) < 1e-9);
});

test("a round wall is covered as one piece", () => {
  const ring = Array.from({ length: 48 }, (_, i): [number, number] => [30 * Math.cos((i * Math.PI) / 24), 30 * Math.sin((i * Math.PI) / 24)]);
  const faces = facesOf({ ...box, profile: { outer: ring, holes: [] } });
  assert.equal(faces.length, 2);
  assert.ok(faces.every((f) => f.pattern));
});

test("export: the marks lie between fill and outline, and every repeat copy is covered as on the canvas", () => {
  const svg = filledSvg(doc({ ...box, stroke: { width: 1, fill: "#000000" } }), "t");
  const at = ["top 1\"", "top 1 pattern", "top 1 outline"].map((k) => svg.indexOf(k)).filter((i) => i > 0);
  assert.equal(at.length, 3);
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  const many: Shape = { ...mesh, repeats: [{ mode: "x", count: 3, gap: 80, radius: 0 }, { mode: "y", count: 2, gap: 80, radius: 0 }] };
  const out = filledSvg(doc(many), "t"), marks = (s: string) => (s.match(/M/g) ?? []).length;
  const exported = [...out.matchAll(/pattern" d="([^"]*)"/g)].reduce((n, m) => n + marks(m[1]), 0);
  assert.equal(exported, facesOf(many).reduce((n, f) => n + marks(f.pattern?.marks[0].d ?? ""), 0));
  assert.equal(exported, 6 * facesOf(mesh).reduce((n, f) => n + marks(f.pattern!.marks[0].d), 0));
});

test("a cut solid's flat side is covered once, however many facets hold it, so no mark is split", () => {
  const ring = Array.from({ length: 48 }, (_, i): [number, number] => [30 + 15 * Math.cos((i * Math.PI) / 24), 30 + 15 * Math.sin((i * Math.PI) / 24)]);
  const [cut] = booleansAuto("minus", [{ ...box, plane: { ...box.plane, o: [0, 0, 0] } }, { ...box, id: 2, thickness: 90, plane: { ...box.plane, o: [0, 0, -20] }, profile: { outer: ring, holes: [] } }], () => 3) as Shape[];
  const solid: Shape = cut.kind === "mesh" ? cut : { ...mesh, mesh: meshOf(cut) }, faces = facesOf({ ...solid, fill: "#8C4AF3", pattern: dots });
  const lids = faces.filter((f) => f.tone === "top" && f.pattern);
  assert.equal(lids.length, 1);
});

test("a flat drawn curve keeps its pattern in the export", () => {
  const k = 16.5, c = (p: [number, number], i: [number, number], o: [number, number]) => ({ p, in: i, out: o });
  const path = { outer: { closed: true, anchors: [c([30, 0], [30, -k], [30, k]), c([0, 30], [k, 30], [-k, 30]), c([-30, 0], [-30, k], [-30, -k]), c([0, -30], [-k, -30], [k, -30])] }, holes: [] };
  const ring = Array.from({ length: 48 }, (_, i): [number, number] => [30 * Math.cos((i * Math.PI) / 24), 30 * Math.sin((i * Math.PI) / 24)]);
  const flat = { ...box, thickness: 0, profile: { outer: ring, holes: [] }, path } as unknown as Shape;
  assert.match(filledSvg(doc(flat), "t"), /pattern" d="M/);
});

test("the document keeps its patterns through a file, and a wrong one is named", () => {
  const d = doc({ ...box, faceFills: [{ n: [0, 0, 1], fill: "#FFFFFF", pattern: { ...dots, kind: "squiggle" } }] });
  assert.deepEqual(checkDoc(d), []);
  assert.deepEqual(docFromSvg(filledSvg(d, "t"))!.shapes, d.shapes);
  assert.ok(checkDoc(doc({ ...box, pattern: { ...dots, size: 0 } })).some((m) => m.includes("pattern")));
  assert.ok(baseMeshOf(box).faces.length);
});

// the user's own pattern
type MP = [number, number][][][];
const rect = (x: number, y: number, w: number, h: number): MP => [[[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]]];
const areaIn = (i: Ink, c: number) => i.layers.filter((l) => l.c === c).flatMap((l) => l.cut).reduce((t, p) => t + p.reduce((s, r, k) => s + (k ? -1 : 1) * Math.abs(r.reduce((q, [x, y], n) => { const [u, v] = r[(n + 1) % r.length]; return q + x * v - u * y; }, 0)) / 2, 0), 0);

test("own pattern: the background is told from the marks, and colours never lie over each other", () => {
  const a = artOf("x", 100, 50, [{ color: "#FFFFFF", shape: rect(0, 0, 100, 50) }, { color: "#FF0000", shape: rect(10, 10, 40, 20) }, { color: "#0000FF", shape: rect(30, 10, 40, 20) }]) as Art;
  assert.equal(a.ground, "#FFFFFF"); assert.equal(a.h, 500); assert.deepEqual([...a.colors].sort(), ["#0000FF", "#FF0000"]);
  const ink = inkOver([[[[0, 0], [30, 0], [30, 15], [0, 15]]]], { kind: "art", art: a, color: "#000000", size: 10, angle: 0 });
  assert.ok(Math.abs(areaIn(ink, a.colors.indexOf("#FF0000")) - 9 * 4) < 0.1);   // 20 × 20 seen of 40 × 20, nine repeats of 10 × 5
  assert.ok(Math.abs(areaIn(ink, a.colors.indexOf("#0000FF")) - 9 * 8) < 0.1);
  assert.deepEqual(cleanArt(JSON.parse(JSON.stringify(a))), a);
});

test("own pattern: halves at opposite edges become one mark, and a band that never ends is one piece", () => {
  const halves = artOf("x", 100, 100, [{ color: "#FF0000", shape: [...rect(0, 40, 10, 20), ...rect(90, 40, 10, 20)] }]) as Art;
  assert.equal(halves.marks.length, 1); assert.ok(!halves.marks[0].runs);
  const band = artOf("x", 100, 100, [{ color: "#FF0000", shape: rect(0, 40, 100, 20) }]) as Art;
  assert.ok(band.marks.every((m) => m.runs));
  const ink = inkOver([[[[0, 0], [30, 0], [30, 10], [0, 10]]]], { kind: "art", art: band, color: "#FF0000", size: 10, angle: 0 });
  assert.equal(all(ink).cut.length, 1);
  assert.ok(Math.abs(areaIn(ink, 0) - 60) < 0.1);
});

test("own pattern: what cannot be repeated is refused in words", () => {
  assert.equal(typeof artOf("x", 100, 100, []), "string");
  assert.equal(typeof artOf("x", 100, 100, [{ color: "#FF0000", shape: rect(0, 0, 100, 100) }]), "string");
  assert.equal(typeof artOf("x", 100, 1, [{ color: "#FF0000", shape: rect(0, 0, 10, 1) }]), "string");
  assert.equal(cleanPattern({ ...dots, kind: "art" }), null);
  assert.equal(cleanArt({ h: 1000, colors: ["#FF0000"], marks: [{ c: 4, rings: [[[0, 0], [1, 0], [1, 1]]] }] }), null);
});

test("own pattern: several colours each go to a side in its tone, and come back from a file", () => {
  const art = artOf("x", 100, 100, [{ color: "#FF0000", shape: rect(10, 10, 20, 20) }, { color: "#00FF00", shape: rect(50, 50, 20, 20) }]) as Art, own: Pattern = { kind: "art", art, color: "#FF0000", size: 12, angle: 15 };
  for (const f of facesOf({ ...box, pattern: own })) assert.deepEqual(f.pattern!.marks.map((m) => m.color).sort(), art.colors.map((c) => tones(c)[f.tone]).sort());
  const d = doc({ ...box, pattern: own });
  assert.deepEqual(checkDoc(d), []);
  assert.deepEqual(docFromSvg(filledSvg(d, "t"))!.shapes, d.shapes);
});

// wrapped on round sides
const rim = (r: number, n = 48) => Array.from({ length: n }, (_, i): [number, number] => [r * Math.cos((i * 2 * Math.PI) / n), r * Math.sin((i * 2 * Math.PI) / n)]);
const can = { ...box, profile: { outer: rim(30), holes: [] } } as ProfileShape, globe = { ...can, ball: true, thickness: 60 } as ProfileShape, cone = { ...can, taper: { top: 0.4 } } as ProfileShape;
const wrapped = { ...dots, wrap: true };

test("wrapped: the sheet keeps lengths, and a point laid on it comes back to where it was", () => {
  for (const s of [can, cone, globe]) {
    const m = baseMeshOf(s), f = patternFrames(s)[0], wall = m.faces.flatMap((q, i) => (q.outer.length < 9 ? [i] : [])), c = chartFor(m.faces, wall, f)!;
    assert.ok(c);
    for (const i of wall) c.flat(i)![0].forEach((p, k) => { const back = c.at(p, c.half(i)), q = m.faces[i].outer[k]; assert.ok(Math.hypot(back[0] - q[0], back[1] - q[1], back[2] - q[2]) < 0.05, `${s.ball} ${i}`); });
    if (!s.ball) for (const i of wall) { const a = c.flat(i)![0], q = m.faces[i].outer; assert.ok(Math.abs(Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]) - Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2])) < 1e-6); }
  }
});

test("wrapped: marks stay on the solid, get narrower toward its edge, and go round when it is turned", () => {
  for (const s of [can, cone, globe]) {
    const own = { ...s, pattern: wrapped }, flat = facesOf({ ...s, pattern: dots }), bent = facesOf(own), turned = facesOf(rotateShape(own, 2, 0.6, [0, 0, 0]));
    const d = (fs: typeof bent) => fs.map((f) => f.pattern?.marks[0].d ?? "").join("");
    assert.notEqual(d(bent), d(flat)); assert.notEqual(d(bent), d(turned));
    for (const f of bent) { const a = nums(f.d), b = nums(f.pattern?.marks[0].d ?? ""); const xs = (v: number[]) => v.filter((_, i) => i % 2 === 0); if (b.length) assert.ok(Math.min(...xs(b)) > Math.min(...xs(a)) - 1.5 && Math.max(...xs(b)) < Math.max(...xs(a)) + 1.5); }
  }
  const wall = facesOf({ ...can, pattern: wrapped }).find((f) => f.tone !== "top")!, widths = wall.pattern!.marks[0].d.split("Z").filter((r) => r.includes("Q")).map((r) => { const x = nums(r).filter((_, i) => i % 2 === 0); return { at: Math.abs((Math.min(...x) + Math.max(...x)) / 2 - nums(wall.d).filter((_, i) => i % 2 === 0).reduce((t, v, _i, l) => t + v / l.length, 0)), w: Math.max(...x) - Math.min(...x) }; }).sort((a, b) => a.at - b.at);
  assert.ok(widths[0].w > 1.5 * widths.at(-1)!.w, `${widths[0].w} ${widths.at(-1)!.w}`);
});

test("wrapped and flat are the same on a box; a drawing from before stays flat", () => {
  facesOf({ ...box, pattern: wrapped }).forEach((f, i) => assert.equal(f.pattern!.marks[0].d, facesOf(box)[i].pattern!.marks[0].d));
  assert.equal(cleanPattern(dots)!.wrap, undefined); assert.equal(cleanPattern(wrapped)!.wrap, true);
  assert.deepEqual(checkDoc(doc({ ...globe, pattern: wrapped })), []);
});
