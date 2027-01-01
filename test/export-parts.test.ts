import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filledSvg } from "../editor/filled-svg";
import { checkDoc } from "../editor/doc-check";
import type { Doc, ProfileShape } from "../editor/model";
import { docOfShape, partsOfExport } from "../plugin/parts";

const box = (id: number, x: number, o: Partial<ProfileShape> = {}): ProfileShape => ({ id, kind: "profile", fill: "#FF6D00", radius: 0, thickness: 20, profile: { outer: [[0, 0], [40, 0], [40, 40], [0, 40]], holes: [] }, plane: { o: [x, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, ...o });

test("an export says which shape each layer is, and each shape's own document opens and draws that one object", () => {
  const doc: Doc = { shapes: [box(1, 0, { group: 9 }), box(2, 80, { group: 9, name: "Lid & co" }), box(3, 160, { hidden: true })], nextId: 10, groups: [{ id: 9, name: "Pair" }] };
  const parts = partsOfExport(filledSvg(doc, "t"));
  assert.deepEqual(parts.map((p) => p.id).sort(), [1, 2]);
  for (const { id } of parts) {
    const own = JSON.parse(docOfShape(JSON.stringify(doc), id)!) as Doc;
    assert.deepEqual(checkDoc(own), []);
    assert.deepEqual(partsOfExport(filledSvg(own, "t")).map((p) => p.id), [id]);
  }
});

test("no key is lost behind a comment in the editor's key list", () => {
  const src = readFileSync(new URL("../editor/editor.ts", import.meta.url), "utf8");
  assert.deepEqual(src.split("\n").filter((l) => /\/\/.*\bif \((k|e\.key) ===/.test(l)), []);
});
