import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj } from "../src/core/iso";
import { toneFromFront } from "../src/model/fill";
import { DEFAULT_LOOK } from "../src/model/fill";

// Seen straight on, (Look.front): the face turned to the viewer is the token, the others
// darker by default.
const C = Cam(0, 0, 1), P = proj(C);

test("seen from the front, the face toward the viewer is the token", () => {
  assert.equal(toneFromFront(P, C, [0, 1, 0]), "front");                       // the front camera looks along -y
  const a = (30 * Math.PI) / 180;
  assert.equal(toneFromFront(P, C, [Math.sin(a), Math.cos(a), 0]), "front");   // turned 30°: still the front
});

test("seen from the front, other faces are darker: right/down the shade pair, left/up the half-shade", () => {
  assert.equal(toneFromFront(P, C, [1, 0, 0]), "right");
  assert.equal(toneFromFront(P, C, [0, 0, -1]), "right");
  assert.equal(toneFromFront(P, C, [-1, 0, 0]), "left");
  assert.equal(toneFromFront(P, C, [0, 0, 1]), "left");
});


import { baseMeshOf, type ProfileShape } from "../editor/model";
import { smoothSurfaces, drawFilled } from "../src/model/fill";
import { rotateShapeBy } from "../editor/rotate";

// a rounded shape's side came out striped (one facet the token, others shades); one smooth side is one face.
test("seen from the front, a rounded side is one tone, not stripes", () => {
  const disc: ProfileShape = { id: 1, kind: "profile", fill: "#FF6D00", radius: 50, thickness: 40,
    profile: { outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] } };
  const a = (35 * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const turned = rotateShapeBy(disc, [[1, 0, 0], [0, c, -s], [0, s, c]], [50, 0, 50]) as ProfileShape;   // tip it toward the viewer
  const mesh = baseMeshOf(turned), view: [number, number, number] = [0, 1, 0];
  const surf = smoothSurfaces(mesh, view);
  const sides = mesh.faces.map((f, i) => ({ f, i })).filter(({ f }) => Math.abs(f.n[0] * turned.plane.n[0] + f.n[1] * turned.plane.n[1] + f.n[2] * turned.plane.n[2]) < 0.5);
  assert.ok(sides.length > 8);
  const dirs = new Set(sides.map(({ i }) => surf[i].n.map((v) => v.toFixed(3)).join()));
  assert.equal(dirs.size, 1);                                                  // every facet of the side: one surface
  const dr = drawFilled(P, C, [mesh], [0], ["#FF6D00"], { ...DEFAULT_LOOK, front: true });
  assert.ok(dr.parts[0].faces.length <= 2);                                    // the lid and the side, nothing striped
});

test("a sharp box keeps its sides apart", () => {
  const box: ProfileShape = { id: 1, kind: "profile", fill: "#FF6D00", radius: 0, thickness: 40,
    profile: { outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } };
  const mesh = baseMeshOf(box), surf = smoothSurfaces(mesh, [0, 1, 0]);
  assert.equal(new Set(surf.map((x) => x.n.map((v) => v.toFixed(3)).join())).size, 6);
});
