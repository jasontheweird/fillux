import { test } from "node:test";
import assert from "node:assert/strict";
import { VIEWS, type Doc, type ProfileShape } from "../editor/model";
import { filledSvg } from "../editor/filled-svg";
import { parseDoc } from "../editor/doc-open";
import { ontoFloor } from "../editor/onto-floor";
import { axisTurn, rotateShapeBy } from "../editor/rotate";
import { withoutNumbers } from "./svg-near";

// Drawings from when the editor only had the Front keep their picture now that it exports the 2D view.
const wall: ProfileShape["plane"] = { o: [10, 0, 5], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] };
const rect = (w: number, h: number) => ({ outer: [[0, 0], [w, 0], [w, h], [0, h]] as [number, number][], holes: [] });
const flat: ProfileShape = { id: 1, kind: "profile", profile: rect(60, 30), plane: wall, thickness: 0, radius: 0, fill: "#0C198C" };
const tilted = rotateShapeBy({ ...flat, id: 2, thickness: 25, fill: "#FF6D00", plane: { ...wall, o: [-70, 0, 0] }, faceFills: [{ n: [1, 0, 0], fill: "#12AB34" }] }, axisTurn([0.6, 0, 0.8], 0.7), [0, 0, 0]) as ProfileShape;
const row: ProfileShape = { ...flat, id: 3, profile: rect(10, 8), plane: { ...wall, o: [0, 0, 60] }, repeats: [{ mode: "z", count: 3, gap: 4, radius: 0 }, { mode: "x", count: 2, gap: 5, radius: 0 }] };
const old: Doc = { shapes: [flat, tilted, row], nextId: 4, look: { depth: "iso3", sweepPct: 8, shadow: false, shadowPct: 6, darkGround: false, front: true } };

test("an old front drawing laid on the floor looks the same from above as it did from the front", () => {
  const before = withoutNumbers(filledSvg(old, "t", { az: 0, k: 0 }, true)), after = withoutNumbers(filledSvg(ontoFloor(old), "t", VIEWS.top, true));
  assert.equal(after.fills, before.fills);
  assert.deepEqual(after.box, before.box);
  assert.equal(after.numbers.length, before.numbers.length);
  after.numbers.forEach((n, i) => assert.ok(Math.abs(n - before.numbers[i]) < 0.05, `${n} vs ${before.numbers[i]}`));
});

test("opening lays it down once: the mark is gone, and other documents stay as they are", () => {
  const doc = parseDoc(JSON.stringify(old)) as Doc;
  assert.equal(doc.look?.front, undefined);
  assert.equal(doc.shapes.length, 2 + 6);                                        // the repeat is its six copies
  assert.equal(new Set(doc.shapes.map((s) => s.id)).size, 8);
  assert.ok(doc.nextId > Math.max(...doc.shapes.map((s) => s.id)));
  assert.deepEqual(ontoFloor(doc), doc);
  const floor: Doc = { shapes: [flat], nextId: 2 };
  assert.equal(ontoFloor(floor), floor);
});

test("a drawing on a repeated object goes with its own copy", () => {
  const host: ProfileShape = { ...flat, id: 1, thickness: 5, repeats: [{ mode: "x", count: 2, gap: 5, radius: 0 }] }, mark: ProfileShape = { ...flat, id: 2, on: 1, repeats: host.repeats };
  const doc = ontoFloor({ ...old, shapes: [host, mark], nextId: 3 }), [h1, h2, m1, m2] = doc.shapes;
  assert.deepEqual([m1.on, m2.on], [h1.id, h2.id]);
});
