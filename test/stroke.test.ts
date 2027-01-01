import { test } from "node:test";
import assert from "node:assert/strict";
import { rectRing } from "../src/model/geom";
import { sceneOf } from "../editor/exports";
import { meshSceneSvg } from "../src/scene/mesh-scene";
import type { ProfileShape } from "../editor/model";

const sq = (id: number, x: number): ProfileShape => ({ id, kind: "profile", profile: { outer: rectRing(5, 5, 10, 10), holes: [] }, plane: { o: [x, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 5, radius: 0 });

test("editor figures export thin grey lines", () => {
  const svg = meshSceneSvg(sceneOf({ shapes: [sq(1, 0), sq(2, 30)], nextId: 3 }, "t", "t"));
  assert.match(svg, /<g stroke="#8e8e97" stroke-width="0.8"/);
  assert.equal((svg.match(/stroke-width="0.4"\/>/g) ?? []).length, 2);     // 0.8 × 0.5
});

test("a scene without an ink keeps the white line and its weight", () => {
  const svg = meshSceneSvg({ id: "x", title: "x", camera: { az: 45, k: 0.5 }, meshes: [{ faces: [], corners: [] }] });
  assert.match(svg, /<g stroke="#ffffff" stroke-width="0.8"/);
  assert.equal((svg.match(/<path [^>]*stroke-width=/g) ?? []).length, 0);
});
