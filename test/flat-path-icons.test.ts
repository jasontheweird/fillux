import { test } from "node:test";
import assert from "node:assert/strict";
import { flatPathIcon } from "../editor/pathfinder-icons";

const count = (svg: string, cls: string) => (svg.match(new RegExp(`class="${cls}"`, "g")) ?? []).length;

test("flat Shapes icons: one grey result, dashed originals where a part goes away", () => {
  for (const k of ["minus", "intersect", "exclude"] as const) {
    const svg = flatPathIcon(k);
    assert.equal(count(svg, "ic-flat"), 1, k);
    assert.equal(count(svg, "ic-ghost"), 2, k);
  }
  assert.equal(count(flatPathIcon("unite"), "ic-ghost"), 0);
});

test("flat Shape Builder icon has the blue drag; Divide shows three pieces", () => {
  assert.equal(count(flatPathIcon("builder"), "ic-drag"), 1);
  assert.equal(count(flatPathIcon("divide"), "ic-flat"), 3);
});

test("flat icons stay inside the 24-unit box", () => {
  for (const k of ["unite", "minus", "intersect", "exclude", "builder", "divide"] as const) {
    const nums = [...flatPathIcon(k).matchAll(/d="([^"]+)"/g)].flatMap((m) => m[1].match(/-?\d+(\.\d+)?/g)!.map(Number));
    assert.ok(nums.every((n) => n >= 0 && n <= 24), k);
  }
});
