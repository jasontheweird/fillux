import { add, cross, dot, extrudeProfile, len, norm, rectRing, scale, sub, type Face, type Mesh, type V3 } from "../src/model/geom";
import { csg } from "./csg";

/**
 * Resizing a solid that came out of a 3D merge or cut: push or pull one of its flat sides along its normal
 *. Like the corner drag on drawn shapes, it never skews the solid:
 * - "stretch": the solid is cut by a plane parallel to the side, as close to it as possible while every face the cut
 *   crosses runs along the push direction; everything beyond the cut moves with the side, so rounded corners travel
 *   whole and only straight faces get longer or shorter;
 * - when no such cut exists (a slanted neighbour), each corner of the side slides along the one edge leaving it, the
 *   same rule as moving an edge of a flat shape, so every face stays flat.
 */
export type Side = { n: V3; d: number; area: number; centre: V3 };

const EPS = 1e-4;

/** The flat sides of a mesh: coplanar faces grouped, with their total area and centre. */
export function sidesOf(m: Mesh): Side[] {
  const groups = new Map<string, Side & { w: number }>();
  for (const f of m.faces) {
    const n = norm(f.n), d = dot(n, f.outer[0]), a = faceArea(f);
    if (a < 1e-9) continue;
    const k = `${n.map((x) => x.toFixed(3)).join(",")}|${d.toFixed(2)}`;
    const c = centroid(f.outer), g = groups.get(k) ?? { n, d, area: 0, centre: [0, 0, 0] as V3, w: 0 };
    g.centre = add(scale(g.centre, g.w / (g.w + a)), c, a / (g.w + a)); g.w += a; g.area += a;
    groups.set(k, g);
  }
  return [...groups.values()].map(({ n, d, area, centre }) => ({ n, d, area, centre }));
}

/** The mesh with side (n, d) moved t along n (t < 0 pushes it in). Null when the move would turn the solid inside out. */
export function pushSide(m: Mesh, side: Pick<Side, "n" | "d">, t: number): Mesh | null {
  const n = norm(side.n), depth = (p: V3) => side.d - dot(n, p);             // 0 on the side, growing into the solid
  const cut = stretchCut(m, depth, n, t);
  if (cut !== null && t < 0) return shrink(m, side.d, n, depth, cut, -t);
  let ring: (r: V3[]) => V3[], mv: (p: V3) => V3;
  if (cut !== null) {
    // a face crossing the cut is split there and the part on the side's side moves. Pulled out, the strip between the
    // two cut lines fills the gap; pushed in, a slice as thick as the push is taken out just past the cut. Either way
    // the new edge lies in the face's own plane (such a face runs along n), so nothing tears at T-junctions.
    const far = cut + Math.max(0, -t), at = (a: V3, b: V3, d: number) => add(a, sub(b, a), (d - depth(a)) / (depth(b) - depth(a)));
    mv = (p) => (depth(p) < cut ? add(p, n, t) : p);
    ring = (r) => r.flatMap((a, i) => {
      const b = r[(i + 1) % r.length], ma = depth(a) < cut, mb = depth(b) < cut, out = [mv(a)];
      if (ma !== mb) { const near = add(at(a, b, cut), n, t), rest = at(a, b, far); out.push(...(ma ? [near, rest] : [rest, near])); }
      return out;
    });
  } else {
    const slide = slideMove(m, depth, n, t);
    if (!slide) return null;
    mv = slide; ring = (r) => r.map(slide);
  }
  const faces: Face[] = m.faces.map((f) => ({ outer: ring(f.outer), holes: f.holes.map(ring), n: f.n }));
  // every face must still face the way it did: a flipped or vanished face means the solid folded over
  if (faces.some((f, i) => faceArea(m.faces[i]) > 1e-9 && dot(newell(f.outer), m.faces[i].n) <= 1e-9)) return null;
  return { faces, corners: m.corners.map(([a, b]) => [mv(a), mv(b)] as [V3, V3]) };
}

/** Stretch: the nearest cut depth, between two layers of points, that only crosses faces running along n. */
function stretchCut(m: Mesh, depth: (p: V3) => number, n: V3, t: number): number | null {
  const layers = [...new Set(m.faces.flatMap((f) => [...f.outer, ...f.holes.flat()].map((p) => Math.round(depth(p) * 1e4) / 1e4)))].sort((a, b) => a - b);
  for (let i = 0; i + 1 < layers.length; i++) {
    const cut = (layers[i] + layers[i + 1]) / 2;
    const ok = m.faces.every((f) => {
      const ds = [...f.outer, ...f.holes.flat()].map(depth);
      return !(Math.min(...ds) < cut && Math.max(...ds) > cut) || Math.abs(dot(norm(f.n), n)) < 1e-3;
    });
    if (!ok) continue;
    // pushed in, the slice taken out (cut to cut + |t|) may only cross faces running along n, else the solid would fold
    if (t < 0 && m.faces.some((f) => {
      const ds = [...f.outer, ...f.holes.flat()].map(depth);
      return Math.abs(dot(norm(f.n), n)) >= 1e-3 && Math.max(...ds) > cut + EPS && Math.min(...ds) < cut - t - EPS;
    })) return null;
    return cut;
  }
  return null;
}

/**
 * Pushed in: the solid without a slice as thick as the push, taken out just past the cut. The part on the side's side
 * moves in by the push and joins the rest (solid booleans, so the many small pieces a merge leaves on its faces do
 * not get in the way).
 */
function shrink(m: Mesh, d: number, n: V3, depth: (p: V3) => number, cut: number, push: number): Mesh | null {
  const pts = m.faces.flatMap((f) => f.outer), far = Math.max(...pts.map(depth)) + 1;
  const ref = norm(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), u = ref, v = cross(n, u);
  const size = 4 * Math.max(...pts.map((p) => len(sub(p, scale(n, d))))) + 10;
  // a slab of space between two depths: a big box whose top faces the side's way
  const slab = (from: number, to: number): Mesh => extrudeProfile({ outer: rectRing(0, 0, size, size), holes: [] }, { o: scale(n, d - to), u, v, n }, to - from, 0);
  const near = csg("intersect", m, slab(-1, cut)), rest = csg("intersect", m, slab(cut + push, far));
  if (!near.faces.length || !rest.faces.length) return null;
  const moved: Mesh = { faces: near.faces.map((f) => ({ outer: f.outer.map((p) => add(p, n, -push)), holes: f.holes.map((h) => h.map((p) => add(p, n, -push))), n: f.n })), corners: near.corners.map(([a, b]) => [add(a, n, -push), add(b, n, -push)] as [V3, V3]) };
  const out = csg("union", moved, rest);
  return out.faces.length ? out : null;
}

/** Slide: each point on the side moves along the single edge direction leaving the side. */
function slideMove(m: Mesh, depth: (p: V3) => number, n: V3, t: number): ((p: V3) => V3) | null {
  const key = (p: V3) => p.map((x) => x.toFixed(4)).join(",");
  const leave = new Map<string, V3[]>();
  for (const f of m.faces) for (const r of [f.outer, ...f.holes]) r.forEach((a, i) => {
    for (const b of [r[(i + 1) % r.length], r[(i + r.length - 1) % r.length]]) {
      if (Math.abs(depth(a)) < EPS && depth(b) > EPS) { const k = key(a); leave.set(k, [...(leave.get(k) ?? []), norm(sub(b, a))]); }
    }
  });
  const shift = new Map<string, V3>();
  for (const [k, dirs] of leave) {
    const e = dirs[0];
    if (dirs.some((q) => len(cross(q, e)) > 1e-3)) return null;                // more than one way out: no clean slide
    const along = dot(e, n);                                                  // negative: the edge goes into the solid
    if (Math.abs(along) < 0.05) return null;
    shift.set(k, scale(e, t / along));
  }
  if (!shift.size) return null;
  return (p) => { const s = shift.get(key(p)); return s ? add(p, s) : p; };
}

function faceArea(f: Face): number {
  const ring = (r: V3[]) => { let s: V3 = [0, 0, 0]; for (let i = 0; i < r.length; i++) s = add(s, cross(r[i], r[(i + 1) % r.length])); return Math.abs(dot(s, norm(f.n))) / 2; };
  return ring(f.outer) - f.holes.reduce((a, h) => a + ring(h), 0);
}
/** A polygon's normal times twice its area (Newell's method). */
const newell = (r: V3[]): V3 => r.reduce((s, p, i) => add(s, cross(p, r[(i + 1) % r.length])), [0, 0, 0] as V3);
const centroid = (r: V3[]): V3 => scale(r.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / r.length);
