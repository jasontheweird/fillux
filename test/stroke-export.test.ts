import { test } from "node:test";
import assert from "node:assert/strict";
import { filledSvg } from "../editor/filled-svg";
import { DEFAULT_STROKE, PX_PER_UNIT, syncProfile, type ProfileShape } from "../editor/model";
import { ellipsePath } from "../editor/bezier";

// an open Pen path is a thin line (a real stroke in Figma), and any flat shape can have a stroke
// with its own colour, as in Illustrator.
const floor = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } as ProfileShape["plane"];
const open: ProfileShape = syncProfile({ id: 1, kind: "profile", profile: { outer: [], holes: [] }, plane: floor, thickness: 0, radius: 0, fill: "#3FA9F5",
  path: { outer: { anchors: [{ p: [0, 0], kind: "corner" }, { p: [40, 0], kind: "corner" }, { p: [40, 30], kind: "corner" }], closed: false }, holes: [] },
  stroke: { width: DEFAULT_STROKE, fill: "#3FA9F5" } });
const body = (svg: string) => svg.split("</metadata>")[1];

test("a new Pen stroke is 1 px in Figma", () => {
  assert.equal(DEFAULT_STROKE * PX_PER_UNIT, 1);
});

test("an open path exports as a real stroke: its line, no fill, its width in px", () => {
  const svg = body(filledSvg({ shapes: [open], nextId: 2 }, "t", { az: 0, k: 1 }));
  assert.match(svg, /fill="none" stroke="#3FA9F5" stroke-width="1" stroke-linecap="round"/);
  assert.doesNotMatch(svg, /Z"/, "an open line is not closed");
});

test("a closed flat shape with a stroke keeps its fill and gets its own stroke colour and width", () => {
  const disc: ProfileShape = syncProfile({ id: 1, kind: "profile", profile: { outer: [], holes: [] }, plane: floor, thickness: 0, radius: 0, fill: "#FF6D00",
    path: { outer: ellipsePath(20, 20, 20, 20), holes: [] }, stroke: { width: 2 / PX_PER_UNIT, fill: "#111111" } });
  const svg = body(filledSvg({ shapes: [disc], nextId: 2 }, "t", { az: 0, k: 1 }));
  assert.match(svg, /fill="#FF6D00" stroke="#111111" stroke-width="2"/);
});

test("a shape without a stroke keeps the thin seam in its own colour", () => {
  const plain: ProfileShape = { ...syncProfile({ ...open, path: { outer: ellipsePath(20, 20, 20, 20), holes: [] } }), stroke: undefined, fill: "#FF6D00" };
  assert.match(body(filledSvg({ shapes: [plain], nextId: 2 }, "t", { az: 0, k: 1 })), /fill="#FF6D00" stroke="#FF6D00" stroke-width="0.6"/);
});
