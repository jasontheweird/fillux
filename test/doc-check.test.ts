import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDoc } from "../editor/doc-check";
import { parseDoc } from "../editor/doc-open";
import type { Doc } from "../editor/model";

test("a document's mistakes come back as sentences", () => {
  const bad = { shapes: [{ id: 1, kind: "profile", profile: { outer: [[0, 0], [1, 0]], holes: [] }, plane: { o: [0, 0, 0], u: [2, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 1, radius: 0, anims: [{ kind: "wobble", duration: 0 }] }], nextId: 2 } as unknown as Doc;
  const p = checkDoc(bad).join(" | ");
  assert.match(p, /unit vectors/); assert.match(p, /3 or more/); assert.match(p, /not one of/); assert.match(p, /duration/);
  assert.equal(typeof parseDoc("{not json"), "string");
});

/** A value that would close its attribute and add an element of its own, were it written into markup as it is. */
const SNEAKY = '0"/><image href="x:" onerror="alert(1)"/><stop offset="0';
const square = (extra: object) => ({ id: 1, kind: "profile", plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, profile: { outer: [[0, 0], [9, 0], [9, 9], [0, 9]], holes: [] }, thickness: 1, radius: 0, ...extra });
const solid = (extra: object) => ({ id: 1, kind: "mesh", offset: [0, 0, 0], mesh: { faces: [{ n: [0, 0, 1], outer: [[0, 0, 0], [9, 0, 0], [9, 9, 0]], holes: [] }] }, ...extra });
const opened = (shape: object, more: object = {}) => parseDoc(JSON.stringify({ shapes: [shape], nextId: 2, ...more }));
const stops = [{ at: 0, color: "#FF0000" }, { at: 1, color: "#0000FF" }];

test("nothing in an opened file's gradients or patterns can reach the page as markup", () => {
  const bad = [
    { angle: 0, stops: [{ ...stops[0], at: SNEAKY }, stops[1]] },
    { angle: 0, stops: [...stops, { at: 1, color: SNEAKY }] },
    { angle: 0, stops, line: [SNEAKY, 0, 1, 1] },
    { angle: SNEAKY, stops },
  ];
  for (const gradient of bad) for (const shape of [square({ gradient }), square({ faceFills: [{ n: [0, 0, 1], fill: "#FF0000", gradient }] }), solid({ gradient }), solid({ faceFills: [{ n: [0, 0, 1], fill: "#FF0000", gradient }] })]) {
    const d = opened(shape);
    assert.ok(typeof d === "string" || !JSON.stringify(d).includes("onerror"), JSON.stringify(gradient));
  }
  const d = opened(square({ pattern: { kind: "dots", color: "#FF0000", size: 8, angle: SNEAKY } }));
  assert.ok(typeof d === "string" || !JSON.stringify(d).includes("onerror"));
  assert.equal(typeof opened(square({ group: SNEAKY }), { groups: [{ id: SNEAKY, name: "g" }] }), "string", "a group's id must be a number");
});

test("a good drawing opens with its gradients and patterns as they were", () => {
  const gradient = { angle: 45, stops, line: [0, 0.25, 1, 0.75], grain: 3 }, pattern = { kind: "dots", color: "#00FF00", size: 8, angle: 30, wrap: true };
  const shape = square({ gradient, pattern, faceFills: [{ n: [0, 0, 1], fill: "#FF0000", gradient, pattern }] });
  const d = opened(shape) as Doc;
  assert.deepEqual(d.shapes[0], shape);
});
