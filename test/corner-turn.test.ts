import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj } from "../src/core/iso";
import { cornerTurnAt, turnedTo } from "../editor/corner-turn";
import { planePoint, type ProfileShape } from "../editor/model";
import type { V2 } from "../src/model/geom";
import { cornerHandles, bboxOnScreen } from "../editor/screen-handles";
import { scalePath } from "../editor/box-scale";
import { syncProfile } from "../editor/model";

// just outside a corner the pointer turns the shape, as in Illustrator.
const top = proj(Cam(0, 1, 1)), iso = proj(Cam(45, Math.tan(Math.PI / 6), 1));
const sq: ProfileShape = { id: 1, kind: "profile", fill: "#000000", radius: 0, thickness: 0, profile: { outer: [[0, 0], [100, 0], [100, 60], [0, 60]], holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } };
const at = (P: typeof top, s: ProfileShape, q: V2) => P(...planePoint(s.plane, q)).slice(0, 2) as V2;

test("only just outside a corner: not on its handle, not inside, not along an edge, not far off", () => {
  const c = at(top, sq, [100, 60]), m = at(top, sq, [50, 30]), out: V2 = [Math.sign(c[0] - m[0]), Math.sign(c[1] - m[1])];
  assert.ok(cornerTurnAt(sq, top, [c[0] + out[0] * 10, c[1] + out[1] * 10]));
  assert.equal(cornerTurnAt(sq, top, [c[0] + out[0] * 3, c[1] + out[1] * 3]), null);
  assert.equal(cornerTurnAt(sq, top, [c[0] - out[0] * 10, c[1] - out[1] * 10]), null);
  assert.equal(cornerTurnAt(sq, top, [c[0] + out[0] * 40, c[1]]), null);
  assert.equal(cornerTurnAt({ ...sq, ball: true }, top, [c[0] + out[0] * 10, c[1] + out[1] * 10]), null);
  assert.equal(cornerTurnAt(null, top, c), null);
});

test("it turns about its middle and follows the pointer, flat or in Iso; Shift takes 15° steps", () => {
  for (const P of [top, iso]) {
    const grab = [0.13, 0.13].map((k, i) => [100, 60][i] * (1 + k)) as V2;                    // on the line from the middle through the corner
    const t = cornerTurnAt(sq, P, at(P, sq, grab))!;
    assert.ok(t);
    const a = Math.atan2(grab[1] - 30, grab[0] - 50) + Math.PI / 5, to: V2 = [50 + 80 * Math.cos(a), 30 + 80 * Math.sin(a)];
    const r = turnedTo(t, P, at(P, sq, to), false)!, mid = planePoint(r.s.plane, [50, 30]);
    mid.forEach((v, i) => assert.ok(Math.abs(v - [50, 30, 0][i]) < 1e-6));
    assert.equal(Math.abs(r.deg), 36); assert.ok(Math.abs(Math.atan2(r.s.plane.u[1], r.s.plane.u[0]) - Math.PI / 5) < 1e-6);
    assert.equal(Math.abs(turnedTo(t, P, at(P, sq, to), true)!.deg), 30);
  }
});

test("a shape with curves has no corner widgets with V, only its box; the box scales its curves", () => {
  const arch: ProfileShape = syncProfile({ ...sq, path: { holes: [], outer: { closed: true, anchors: [{ p: [0, 0], kind: "corner" }, { p: [100, 0], out: [0, 60], kind: "corner" }, { p: [0, 0.01], in: [0, 60], kind: "corner" }] } } });
  assert.equal(cornerHandles(sq, top).length, 4); assert.ok(arch.profile.outer.length > 8);
  assert.equal(cornerHandles(arch, top).length, 0);
  const { box, handles } = bboxOnScreen(arch, top); assert.equal(handles.length, 8);
  const to = { x0: 0, y0: 0, x1: box.x1 * 2, y1: box.y1 * 3 }, big = syncProfile({ ...arch, path: scalePath(arch.path!, box, to) }), b = bboxOnScreen(big, top).box;
  assert.ok(Math.abs(b.x1 - to.x1) < 0.5 && Math.abs(b.y1 - to.y1) < 1, JSON.stringify([b, to]));
  assert.deepEqual(big.path!.outer.anchors[1].out, [0, 180]);
});
