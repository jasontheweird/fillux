import { inPolygon, add, cross, dot, len, norm, scale, sub, type Plane, type V2, type V3 } from "../src/model/geom";
import type { Projector } from "../src/core/iso";
import { baseMeshOf, type ProfileShape } from "./model";

/**
 * Rounding a box's other faces: a shape rounds the corners of the face it was pushed from, so on a
 * box any face can be the rounded one by building the same box again pushed from that face. The box looks the same;
 * its corner anchors and rounding widgets move to the face that was clicked. One face's corners round at a time:
 * rounding that was on another face is dropped.
 */
export type BoxAxes = { c0: V3; edges: [V3, V3, V3] };      // a corner, and the box's three edges from it (the last = pushed)

/** The box a shape is, when it is one: a four-cornered outline with square corners, no holes, some thickness. */
export function boxAxes(s: ProfileShape): BoxAxes | null {
  const r = s.profile.outer;
  if (r.length !== 4 || s.profile.holes.length || s.thickness <= 0.01 || s.taper || s.cuts?.length) return null;
  const e = (i: number): V2 => [r[(i + 1) % 4][0] - r[i][0], r[(i + 1) % 4][1] - r[i][1]];
  for (let i = 0; i < 4; i++) {
    const a = e(i), b = e((i + 1) % 4), la = Math.hypot(...a), lb = Math.hypot(...b);
    if (la < 1e-6 || lb < 1e-6 || Math.abs(a[0] * b[0] + a[1] * b[1]) > 1e-3 * la * lb) return null;
  }
  const to3 = (q: V2): V3 => add(add(s.plane.o, s.plane.u, q[0]), s.plane.v, q[1]);
  const vec = (q: V2): V3 => add(scale(s.plane.u, q[0]), s.plane.v, q[1]);
  return { c0: to3(r[0]), edges: [vec(e(0)), vec([r[3][0] - r[0][0], r[3][1] - r[0][1]]), scale(norm(s.plane.n), s.thickness)] };
}

/** Which face a normal belongs to: the edge it runs along (0, 1, 2 = pushed) and which end (+1 far, −1 near). */
export function faceOf(b: BoxAxes, n: V3): { axis: 0 | 1 | 2; side: 1 | -1 } | null {
  for (const axis of [0, 1, 2] as const) {
    const c = dot(norm(n), norm(b.edges[axis]));
    if (Math.abs(c) > 0.99) return { axis, side: c > 0 ? 1 : -1 };
  }
  return null;
}

/** The same box pushed from the given face, so that face is the one its anchors and rounding act on. */
export function pushFrom(s: ProfileShape, face: { axis: 0 | 1 | 2; side: 1 | -1 }): ProfileShape | null {
  const b = boxAxes(s);
  if (!b) return null;
  if (face.axis === 2 && face.side === 1) return s;                          // already the pushed face
  const V = b.edges[face.axis], [P, Q] = b.edges.filter((_, i) => i !== face.axis);
  const n = face.side === 1 ? norm(V) : scale(norm(V), -1);
  const base = face.side === 1 ? b.c0 : add(b.c0, V);                          // the face opposite the clicked one
  const u = norm(P), v = cross(n, u);
  const to2 = (p: V3): V2 => [dot(sub(p, base), u), dot(sub(p, base), v)];
  const outer = [base, add(base, P), add(add(base, P), Q), add(base, Q)].map(to2);
  const plane: Plane = { o: base, u, v, n };
  // the same edge pushed the other way keeps its rounding (top and bottom round alike); another face starts sharp
  const keep = face.axis === 2;
  const { radii: _r, ...rest } = s;
  return { ...rest, profile: { outer, holes: [] }, plane, thickness: len(V), radius: keep ? s.radius : 0, ...(keep && s.radii ? { radii: [...s.radii].reverse() } : {}) };
}

export type FaceHit = { id: number; face: { axis: 0 | 1 | 2; side: 1 | -1 }; poly: V2[]; n: V3 };
/** The box face under a screen point (the nearest of those turned to the viewer), with its outline on screen. */
export function faceAt(s: ProfileShape, P: Projector, toward: V3, p: V2): FaceHit | null {
  const b = boxAxes(s);
  if (!b) return null;
  let best: { depth: number; outer: V3[]; n: V3 } | null = null;
  for (const f of baseMeshOf(s).faces) {
    if (dot(f.n, toward) <= 1e-6) continue;
    const depth = f.outer.reduce((t, q) => t + dot(q, toward), 0) / f.outer.length;
    if (inPolygon(f.outer.map((q) => P(...q) as V2), p) && (!best || depth > best.depth)) best = { depth, outer: f.outer, n: f.n };
  }
  const face = best && faceOf(b, best.n);
  return best && face ? { id: s.id, face, poly: best.outer.map((q) => P(...q) as V2), n: best.n } : null;
}
