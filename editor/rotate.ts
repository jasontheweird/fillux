import type { Projector } from "../src/core/iso";
import { toSegment, wiresBy, type Face, type Mesh, type Plane, type V2, type V3 } from "../src/model/geom";
import type { Bounds } from "./align";
import { baked, screenToPlane, type Shape } from "./model";

/**
 * Rotate, as in Blender or Spline: R shows three rings round the selected shapes, one per axis (X red,
 * Y green, Z blue), each in the plane it turns in. Drag a ring and the shapes turn about that axis through the middle
 * of their box, as far as the pointer goes round the ring (read in its own plane); Cmd/Ctrl: 15° steps. Shift + drag
 * anywhere: the trackball, a free turn every way at once.
 */
export type Axis = 0 | 1 | 2;
export const AXIS_NAME = ["X", "Y", "Z"] as const;
export const SNAP_DEG = 15;
const RING_PICK = 7, RING_MARGIN = 1.15;                              // px from a ring that grabs it; rings sit outside the shapes

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** A turn as a 3 x 3 matrix (rows), so turns about any axis can be put together (the trackball). */
export type Turn3 = [V3, V3, V3];
export const IDENTITY: Turn3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const applyTurn = (m: Turn3, v: V3): V3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
/** a then b: the turn b · a. */
export const thenTurn = (a: Turn3, b: Turn3): Turn3 => b.map((row) => [0, 1, 2].map((j) => row[0] * a[0][j] + row[1] * a[1][j] + row[2] * a[2][j])) as Turn3;
/** A turn of `t` radians about a unit axis (right-handed). */
export function axisTurn(a: V3, t: number): Turn3 {
  const c = Math.cos(t), s = Math.sin(t), k = 1 - c, [x, y, z] = a;
  return [[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]];
}
const E: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** X, Y, Z angles (radians) as one turn: about X first, then Y, then Z, all world axes (Blender's XYZ Euler). */
export const eulerTurn = ([x, y, z]: V3): Turn3 => thenTurn(thenTurn(axisTurn(E[0], x), axisTurn(E[1], y)), axisTurn(E[2], z));
/** The X, Y, Z angles of a turn (the inverse of eulerTurn; Y kept within ±90°). */
export function eulerOf(m: Turn3): V3 {
  const y = Math.asin(Math.max(-1, Math.min(1, -m[2][0])));
  if (Math.abs(m[2][0]) > 1 - 1e-9) return [Math.atan2(-m[1][2], m[1][1]), y, 0];   // straight up or down: Z folds into X
  return [Math.atan2(m[2][1], m[2][2]), y, Math.atan2(m[1][0], m[0][0])];
}
/** A direction turned `t` radians about a world axis (right-handed). */
export const turn = (v: V3, axis: Axis, t: number): V3 => applyTurn(axisTurn(E[axis], t), v);

/** A shape turned about an axis through `pivot`. */
export const rotateShape = (s: Shape, axis: Axis, t: number, pivot: V3): Shape => (t ? rotateShapeBy(s, axisTurn(E[axis], t), pivot) : s);
/** A shape turned by `m` about `pivot`: a profile's plane turns (the outline stays as drawn on it); a solid's points do. */
export function rotateShapeBy(s: Shape, m: Turn3, pivot: V3): Shape {
  const dir = (v: V3) => applyTurn(m, v), at3 = (p: V3) => plus(pivot, dir(sub(p, pivot)));
  if (s.faceFills?.length) s = { ...s, faceFills: s.faceFills.map((f) => ({ ...f, n: dir(f.n) })) };   // a face's colour turns with it
  if (s.kind === "profile") return { ...s, plane: { o: at3(s.plane.o), u: dir(s.plane.u), v: dir(s.plane.v), n: dir(s.plane.n) } };
  // a solid's points are kept relative to its offset: turn them where they are in the world, then take the offset off
  const b = baked(s), at = (p: V3) => sub(at3(plus(p, b.offset)), b.offset);
  const face = (f: Face): Face => ({ ...f, outer: f.outer.map(at), holes: f.holes.map((h) => h.map(at)), n: dir(f.n) });
  const turn = (m: Mesh): Mesh => ({ faces: m.faces.map(face), corners: m.corners.map(([p, q]) => [at(p), at(q)]), ...wiresBy(m, at) });
  const f = b.taperFrom, n = f && dir(f.side.n);                               // the solid before its taper turns along (taper.ts)
  const before = f && n ? { taperFrom: { ...f, mesh: turn(f.mesh), side: { n, d: dot(n, at(scale(f.side.n, f.side.d))) } } } : {};
  return { ...b, mesh: turn(b.mesh), axes: (b.axes ?? E).map(dir) as [V3, V3, V3], ...before };
}

/**
 * The trackball (Shift + drag): a pointer step turns the shapes as if rolling a ball under it, about the axis in the
 * screen's plane square to the step, the front of the ball following the pointer. `toward`: towards the viewer.
 */
export function trackballTurn(P: Projector, toward: V3, pivot: V3, from: V2, to: V2): Turn3 {
  const dx = to[0] - from[0], dy = to[1] - from[1], len = Math.hypot(dx, dy);
  if (len < 1e-6) return IDENTITY;
  const t = unit(toward), o = P(...pivot);
  // the world directions that show as screen right and screen up
  let r = cross([0, 0, 1], t);
  r = Math.hypot(...r) < 1e-6 ? [1, 0, 0] : unit(r);
  if (P(...plus(pivot, r))[0] < o[0]) r = scale(r, -1);
  let u = unit(cross(t, r));
  if (P(...plus(pivot, u))[1] > o[1]) u = scale(u, -1);
  const along = unit(plus(scale(r, dx), scale(u, -dy)));
  return axisTurn(unit(cross(t, along)), len * TRACKBALL_RAD_PER_PX);
}
const TRACKBALL_RAD_PER_PX = 0.01;

/** The plane a turn about `axis` happens in, through `pivot` (u × v = the axis, so angles in it turn the right way). */
export function turnPlane(axis: Axis, pivot: V3): Plane {
  const e = (a: number): V3 => [a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0];
  return { o: pivot, u: e((axis + 1) % 3), v: e((axis + 2) % 3), n: e(axis) };
}
export const middleOf = (b: Bounds): V3 => [0, 1, 2].map((a) => (b.min[a] + b.max[a]) / 2) as V3;

/** The rings' radius: round the box's corners, a little outside them (one radius for all three, as in Blender). */
export function ringRadius(b: Bounds): number {
  const h = [0, 1, 2].map((a) => (b.max[a] - b.min[a]) / 2);
  return Math.max(1, Math.hypot(h[0], h[1], h[2]) * RING_MARGIN);
}
/** The rings worth showing: not one seen edge-on (a line across the shapes, as X and Z are from the Front). */
export function shownRings(P: Projector, pivot: V3): Axis[] {
  return ([0, 1, 2] as Axis[]).filter((a) => {
    const pl = turnPlane(a, pivot), o = P(...pivot), u = P(...plus(pivot, pl.u)), v = P(...plus(pivot, pl.v));
    const pu = [u[0] - o[0], u[1] - o[1]], pv = [v[0] - o[0], v[1] - o[1]];
    return Math.abs(pu[0] * pv[1] - pu[1] * pv[0]) > 0.12 * Math.max(pu[0] ** 2 + pu[1] ** 2, pv[0] ** 2 + pv[1] ** 2);
  });
}
/** The ring under the pointer (the nearest within a few pixels), or null. */
export function ringAt(P: Projector, pivot: V3, r: number, p: V2): Axis | null {
  let best: Axis | null = null, bestD = RING_PICK;
  for (const a of shownRings(P, pivot)) {
    const ring = turnRing(P, a, pivot, r);
    for (let i = 1; i < ring.length; i++) { const d = toSegment(p, ring[i - 1], ring[i]); if (d < bestD) { bestD = d; best = a; } }
  }
  return best;
}

/** How far the pointer went round the pivot from `from` to `to`, read in the plane of the turn (radians). */
export function turnAngle(P: Projector, axis: Axis, pivot: V3, from: V2, to: V2): number {
  const pl = turnPlane(axis, pivot), a = screenToPlane(P, pl, ...from), b = screenToPlane(P, pl, ...to);
  if (a && b && Math.hypot(...a) > 1e-6 && Math.hypot(...b) > 1e-6) return wrap(Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0]));
  // the plane is seen edge-on: read the turn on screen round the pivot instead
  const o = P(...pivot);
  return -wrap(Math.atan2(to[1] - o[1], to[0] - o[0]) - Math.atan2(from[1] - o[1], from[0] - o[0]));
}
const wrap = (t: number) => Math.atan2(Math.sin(t), Math.cos(t));
export const snapped = (t: number, on: boolean) => (on ? (Math.round((t * 180) / Math.PI / SNAP_DEG) * SNAP_DEG * Math.PI) / 180 : t);

/** A ring of radius r round the pivot in the plane of a turn about `axis`, on screen (an ellipse). */
export function turnRing(P: Projector, axis: Axis, pivot: V3, r: number, steps = 72): V2[] {
  const pl = turnPlane(axis, pivot);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = (2 * Math.PI * i) / steps;
    return P(...plus(pivot, plus(scale(pl.u, r * Math.cos(t)), scale(pl.v, r * Math.sin(t)))));
  });
}
const scale = (v: V3, k: number): V3 => [v[0] * k, v[1] * k, v[2] * k];

