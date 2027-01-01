import { outlineLift, outlinePlane } from "./taper";
import type { Camera, Projector } from "../src/core/iso";
import { add, dot, type V2, type V3 } from "../src/model/geom";
import { boxHandles, boxOf, type Box, type Handle } from "./box-scale";
import { planePoint, radiusAt, type MeshShape, type ProfileShape } from "./model";
import { sidesOf, type Side } from "./push-pull";

/**
 * Where the editor's handles sit on screen for a shape (all worked out from the camera, no editor state): a solid's
 * push/pull side squares, a curve's (or a ball's 3D) bounding box, an outline's corner anchors and rounding widgets;
 * plus the view direction, which drawing and picking share.
 */
const SIDE_MIN_SHARE = 0.03;   // sides smaller than this share of the largest one (a rounded corner's strips) get no handle
/** The push/pull handles of a solid: its flat sides that face the viewer, at their centres on screen. */
export function sideHandles(s: MeshShape, P: Projector, C: Camera): Array<{ side: Side; at: V2 }> {
  const sides = sidesOf(s.mesh), big = Math.max(0, ...sides.map((q) => q.area)), v = towardView(C);
  return sides.filter((q) => q.area >= big * SIDE_MIN_SHARE && dot(q.n, v) > 0.05).map((side) => ({ side, at: P(...add(side.centre, s.offset)) as V2 }));
}
export const towardView = (C: Camera): V3 => { const zf = Math.sqrt(Math.max(0, 1 - C.k * C.k)); return zf < 1e-9 ? [0, 0, 1] : [Math.sin(C.az), Math.cos(C.az), C.k / zf]; };
/**
 * A curved shape's bounding box: Illustrator's 8 handles, on its top face. A ball's box is the whole 3D box around it
 *: its 12 edges and a handle on each of its 8 corners. A top corner resizes it and, dragged up or
 * down, changes its height; a bottom corner only resizes it, so it keeps resting on its plane.
 */
export type BoxLine = { pts: V2[]; closed: boolean };
export type BoxHandle = { h: Handle; at: V2; keepHeight?: boolean };
export function bboxOnScreen(s: ProfileShape, P: Projector): { box: Box; outline: BoxLine[]; handles: BoxHandle[] } {
  const box = boxOf(s.profile.outer), at = (lift: number) => (q: V2) => P(...add(planePoint(s.plane, q), s.plane.n, lift)) as V2;
  const rect: V2[] = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]];
  if (!s.ball) { const on = at(outlineLift(s)); return { box, outline: [{ pts: rect.map(on), closed: true }], handles: boxHandles(box).map((q) => ({ h: q.h, at: on(q.at) })) }; }
  const lo = at(0), hi = at(s.thickness), corners = boxHandles(box).filter((q) => q.h[0] && q.h[1]);
  return {
    box,
    outline: [{ pts: rect.map(lo), closed: true }, { pts: rect.map(hi), closed: true }, ...rect.map((q) => ({ pts: [lo(q), hi(q)], closed: false }))],
    handles: [...corners.map((q) => ({ h: q.h, at: hi(q.at) })), ...corners.map((q) => ({ h: q.h, at: lo(q.at), keepHeight: true }))],
  };
}
export type Corner = { index: number; at: V2; widget: V2; corner: V2; dir: V2; sinHalf: number; gap: number };
const WIDGET_GAP = 14;   // screen pixels between a sharp corner and its radius widget, as in Illustrator's Live Corners
/**
 * The sharp corners of a shape's outline (a curve has none), on its top face. Each has its anchor (`at`) and its radius
 * widget, which sits on the corner's bisector: a fixed gap inside the corner, then further in as the radius grows
 * (at the centre of the rounded arc, r / sin(half angle) from the corner). A shape with curves has none here: its outline is
 * the curve cut into short lines, whose bends are no corners; V gives it its box, A its anchors.
 */
export function cornerHandles(s: ProfileShape, P: Projector): Corner[] {
  if (s.path || s.image) return [];                                           // a picture: its box too, so it scales as a whole
  const top = outlinePlane(s), r = s.profile.outer, n = r.length;
  const o = P(...top.o), pu = P(...add(top.o, top.u)), pv = P(...add(top.o, top.v));
  const unitPx = Math.max(1e-6, (Math.hypot(pu[0] - o[0], pu[1] - o[1]) + Math.hypot(pv[0] - o[0], pv[1] - o[1])) / 2), gap = WIDGET_GAP / unitPx;
  // seen edge-on (a floor shape from the front or side) the rounding cannot be seen: no widget, so it is never grabbed by mistake
  const edgeOn = Math.abs((pu[0] - o[0]) * (pv[1] - o[1]) - (pu[1] - o[1]) * (pv[0] - o[0])) < 0.05 * unitPx * unitPx;
  const out: Corner[] = [];
  r.forEach((p, i) => {
    const a = r[(i + n - 1) % n], b = r[(i + 1) % n], la = Math.hypot(a[0] - p[0], a[1] - p[1]) || 1, lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const ua: V2 = [(a[0] - p[0]) / la, (a[1] - p[1]) / la], ub: V2 = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
    const angle = Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1])));
    if (angle >= (150 * Math.PI) / 180) return;
    const bl = Math.hypot(ua[0] + ub[0], ua[1] + ub[1]) || 1, dir: V2 = [(ua[0] + ub[0]) / bl, (ua[1] + ub[1]) / bl], sinHalf = Math.max(0.05, Math.sin(angle / 2));
    const d = gap + radiusAt(s, i) / sinHalf, w: V2 = [p[0] + dir[0] * d, p[1] + dir[1] * d];
    out.push({ index: i, at: P(...planePoint(top, p)) as V2, widget: edgeOn ? [NaN, NaN] : P(...planePoint(top, w)) as V2, corner: p, dir, sinHalf, gap });
  });
  return out;
}
