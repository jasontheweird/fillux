import { test } from "node:test";
import assert from "node:assert/strict";
import { clipsRound, clipTree, makeClip, maskIds, releaseClip } from "../editor/clips";
import { addCopies, groupSelection, ungroupSelection } from "../editor/groups";
import { checkDoc } from "../editor/doc-check";
import { docFromSvg, filledSvg } from "../editor/filled-svg";
import { idOf, imageUrl, keepImage, keepImagesOf } from "../editor/image-store";
import type { Doc, ProfileShape } from "../editor/model";

// pictures dropped from the computer, and clipping masks as in Illustrator.
const sq = (id: number, x: number, size: number, o: Partial<ProfileShape> = {}): ProfileShape => ({ id, kind: "profile", fill: "#FF6D00", radius: 0, thickness: 0, name: `S${id}`, profile: { outer: [[0, 0], [size, 0], [size, size], [0, size]], holes: [] }, plane: { o: [x, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, ...o });
const TOP = { az: 0, k: 1 }, doc = (...shapes: ProfileShape[]): Doc => ({ shapes, nextId: 20 });
const viewBox = (svg: string) => /viewBox="([^"]+)"/.exec(svg)![1].split(" ").map(Number);

test("make: the top shape masks the rest, which show only inside it; the picture's box is what is seen", () => {
  const d = makeClip(doc(sq(1, 0, 100), sq(2, 50, 100), sq(3, 10, 20)), new Set([1, 2, 3])) as Doc;
  assert.deepEqual(d.groups, [{ id: 20, name: "Clip Group", clip: 3 }]); assert.deepEqual([...maskIds(d)], [3]); assert.deepEqual(checkDoc(d), []);
  const svg = filledSvg(d, "t", TOP);
  assert.match(svg, /<g id="Clip Group" data-group="20" data-mask="S3" clip-path="url\(#clip-1\)"><clipPath id="clip-1"><path d="[^"]+" clip-rule="evenodd"\/><\/clipPath><g id="S1"/);
  assert.ok(!svg.includes('<g id="S3"')); assert.ok(Math.abs(viewBox(svg)[2] - 88) < 0.5);                       // 20 units × 4 px, and the margin
  assert.deepEqual(docFromSvg(svg), JSON.parse(JSON.stringify(d)));
});

test("make says why not: one shape, a group on top, an open path, a mask already", () => {
  assert.match(String(makeClip(doc(sq(1, 0, 9)), new Set([1]))), /select the artwork/);
  const g = groupSelection(doc(sq(1, 0, 9), sq(2, 0, 9), sq(3, 0, 9)), new Set([2, 3]));
  assert.match(String(makeClip(g, new Set([1, 2, 3]))), /is a group/);
  const open = sq(2, 0, 9, { path: { outer: { closed: false, anchors: [{ p: [0, 0], kind: "corner" }, { p: [9, 0], kind: "corner" }] }, holes: [] } });
  assert.match(String(makeClip(doc(sq(1, 0, 9), open), new Set([1, 2]))), /no inside/);
  const made = makeClip(doc(sq(1, 0, 9), sq(2, 0, 9)), new Set([1, 2])) as Doc;
  assert.match(String(makeClip(made, new Set([1, 2]))), /already/);
});

test("release puts the shapes back on their own in the same order; ungrouping does the same; nested masks go one at a time", () => {
  const start = doc(sq(1, 0, 100), sq(2, 10, 50), sq(3, 12, 20)), one = makeClip(start, new Set([1, 2])) as Doc;
  assert.deepEqual(releaseClip(one, new Set([1]))!.shapes, start.shapes); assert.equal(maskIds(ungroupSelection(one, new Set([1, 2]))).size, 0);
  const two = makeClip(one, new Set([1, 2, 3])) as Doc;
  assert.deepEqual(clipsRound(two, two.shapes[0]).map((g) => g.clip), [3, 2]);
  assert.equal((filledSvg(two, "t", TOP).match(/data-group/g) ?? []).length, 2);
  const back = releaseClip(two, new Set([1]))!;
  assert.deepEqual([...maskIds(back)], [2]); assert.deepEqual(releaseClip(back, new Set([1]))!.shapes.map((s) => s.group), [undefined, undefined, undefined]);
  assert.equal(releaseClip(start, new Set([1])), null);
});

test("a copied mask masks its own copy; a deleted or hidden mask masks nothing; shapes between stay outside the group", () => {
  const d = makeClip(doc(sq(1, 0, 100), sq(2, 10, 20)), new Set([1, 2])) as Doc, r = addCopies(d, d.shapes, (s) => s);
  assert.equal(maskIds(r.doc).size, 2); assert.ok(r.ids.includes([...maskIds(r.doc)].find((i) => i !== 2)!));
  assert.equal(maskIds({ ...d, shapes: d.shapes.filter((s) => s.id !== 2) }).size, 0); assert.equal(maskIds({ ...d, shapes: d.shapes.map((s) => (s.id === 2 ? { ...s, hidden: true } : s)) }).size, 0);
  const three: Doc = { ...d, shapes: [d.shapes[0], sq(9, 0, 5), d.shapes[1], sq(8, 0, 5, { group: 20 })] }, tree = clipTree(three, [0, 1, 2, 3], (i) => three.shapes[i]);
  assert.deepEqual(tree, [{ part: 1 }, { group: 20, name: "Clip Group", masks: [2], kids: [{ part: 0 }, { part: 3 }] }]);
});

test("a picture stays out of the document and rides in the export once for each place; opening the export brings it back", () => {
  const url = "data:image/png;base64,iVBORw0KGgo=", id = idOf(url), d = doc(sq(1, 0, 50, { image: { id, w: 20, h: 20 }, stroke: { width: 1, fill: "#000000" } }));
  assert.equal(imageUrl(id), undefined); assert.deepEqual(checkDoc(d), []); assert.equal(checkDoc(doc(sq(1, 0, 50, { image: { id: "a b", w: 0, h: 1 } }))).length, 1);
  keepImage(id, url);
  const svg = filledSvg(d, "t", TOP);
  assert.equal(svg.split(url).length - 1, 1); assert.ok(!JSON.stringify(docFromSvg(svg)).includes("base64")); assert.match(svg, /fill="none" stroke="#000000"/);
  keepImagesOf(svg.split(id).join("im-other")); assert.equal(imageUrl("im-other"), url);
  keepImage("im-bad", "https://example.com/a.png"); assert.equal(imageUrl("im-bad"), undefined);
});

// a picture masked by a circle, the circle given thickness: the picture spread over the sides.
import { lidOf, ridersOf } from "../editor/clips";
import { Cam, proj, towardViewer } from "../src/core/iso";
import { translate, VIEWS } from "../editor/model";
const isoCam = Cam(VIEWS.iso.az, VIEWS.iso.k, 1), belowCam = Cam(0, -0.9, 1);
const coin = (t: number): Doc => { const d = makeClip(doc(sq(1, 0, 100), sq(2, 10, 50)), new Set([1, 2])) as Doc, m = d.shapes[1] as ProfileShape; return { ...d, shapes: [translate(d.shapes[0], [0, 0, t]), { ...m, thickness: t, fill: "#12AB34" }] }; };

test("a mask with thickness is drawn as a solid, its artwork only inside the lid it lies on", () => {
  const svg = filledSvg(coin(20), "t", { az: VIEWS.iso.az, k: VIEWS.iso.k });
  assert.match(svg, /<g id="Clip Group" data-group="20"><g id="S2" data-shape="2">/);
  assert.match(svg, /<g id="Artwork" data-group="20" data-mask="S2" clip-path="url\(#clip-\d+\)"><clipPath id="clip-\d+"><path d="([^"]+)" clip-rule="evenodd"\/><\/clipPath><g id="S1"/);
  const lid = lidOf(coin(20), coin(20).groups![0], proj(isoCam), towardViewer(isoCam))!.d;
  assert.equal((lid.match(/[ML]/g) ?? []).length, 4);                              // the square lid alone, no side
  assert.ok(svg.indexOf('id="S2"') < svg.indexOf('id="Artwork"'));
  assert.equal(lidOf(coin(0), coin(0).groups![0], proj(isoCam), towardViewer(isoCam)), null);
});

test("seen from below the artwork on top is gone and the solid stays", () => {
  const d = coin(20), away = lidOf(d, d.groups![0], proj(belowCam), towardViewer(belowCam))!;
  assert.equal(away.d, "");
  const tree = clipTree(d, [0, 1], (i) => d.shapes[i], () => away);
  assert.deepEqual(tree, [{ group: 20, name: "Clip Group", masks: [1], kids: [], lid: "" }]);
});

test("the artwork rides on the lid that is seen, not on the side that stays", () => {
  const toward = towardViewer(isoCam), flat = coin(0);
  assert.deepEqual(ridersOf(flat, flat.shapes[1] as ProfileShape, toward), [1]);
  assert.deepEqual(ridersOf(flat, flat.shapes[1] as ProfileShape, [0, 0, -1]), []);
  const solid = coin(20), under: Doc = { ...solid, shapes: [translate(solid.shapes[0], [0, 0, -20]), solid.shapes[1]] };
  assert.deepEqual(ridersOf(solid, solid.shapes[1] as ProfileShape, toward), [1]);
  assert.deepEqual(ridersOf(under, under.shapes[1] as ProfileShape, toward), []);
});
