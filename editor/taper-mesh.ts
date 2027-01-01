import { add, dot, scale, sub, type Face, type Mesh, type V3 } from "../src/model/geom";

/** The geometry of Taper (taper.ts): one flat side of a mesh shrunk toward its own centre. */
export type FlatSide = { n: V3; d: number };

const EPS = 1e-4;
export const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
/** A polygon's normal by Newell's method (any winding, non-convex included), not normalised. */
function newell(r: readonly V3[]): V3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [x, y, z];
}
const areaOf = (r: readonly V3[]) => Math.hypot(...newell(r)) / 2;
export const onSide = (side: FlatSide) => (p: V3) => Math.abs(dot(side.n, p) - side.d) < EPS * 10;
const isSideFace = (side: FlatSide) => (f: Face) => dot(unit(f.n), side.n) > 1 - 1e-3 && onSide(side)(f.outer[0]);

/** The centre of the side: the area-weighted centre of its faces (holes taken out). */
export function sideCentre(m: Mesh, side: FlatSide): V3 | null {
  let w = 0, c: V3 = [0, 0, 0];
  for (const f of m.faces.filter(isSideFace(side))) {
    for (const [ring, sign] of [[f.outer, 1], ...f.holes.map((h) => [h, -1] as const)] as const) {
      const a = areaOf(ring) * sign, mid = scale(ring.reduce((t: V3, q) => add(t, q), [0, 0, 0]), 1 / ring.length);
      c = add(c, mid, a); w += a;
    }
  }
  return Math.abs(w) < 1e-12 ? null : scale(c, 1 / w);
}

/** Consecutive points that came together after the taper, kept once. */
function dedupe(r: readonly V3[]): V3[] {
  const out = r.filter((p, i) => Math.hypot(...sub(p, r[(i + r.length - 1) % r.length])) > EPS);
  return out.length ? out : [r[0]];
}

/**
 * The mesh with the side shrunk toward its centre to `s` of its size (1: as it is, 0: one point). Faces that close to
 * nothing go; the faces around it lean in, their normals taken from their new shape.
 */
export function taperMesh(m: Mesh, side: FlatSide, s: number): Mesh {
  const k = Math.min(1, Math.max(0, s)), c = sideCentre(m, side);
  if (!c || k === 1) return m;
  const on = onSide(side), mv = (p: V3): V3 => (on(p) ? add(c, scale(sub(p, c), k)) : p);
  const faces = m.faces.flatMap((f): Face[] => {
    const outer = dedupe(f.outer.map(mv));
    if (outer.length < 3 || areaOf(outer) < 1e-9) return [];
    const holes = f.holes.map((h) => dedupe(h.map(mv))).filter((h) => h.length >= 3 && areaOf(h) > 1e-9);
    const moved = f.outer.some(on);
    if (!moved) return [{ ...f, outer, holes }];
    const nn = unit(newell(outer));
    return [{ outer, holes, n: dot(nn, f.n) < 0 ? scale(nn, -1) : nn }];
  });
  const seg = ([a, b]: [V3, V3]): [V3, V3] => [mv(a), mv(b)];
  const long = ([a, b]: [V3, V3]) => Math.hypot(...sub(a, b)) > EPS;
  return { ...m, faces, corners: m.corners.map(seg).filter(long), ...(m.wires ? { wires: m.wires.map(seg).filter(long) } : {}) };
}
