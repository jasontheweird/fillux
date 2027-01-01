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
