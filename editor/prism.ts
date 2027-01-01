import polygonClipping from "polygon-clipping";
import { cross, dot, norm, sub, type Plane, type V2, type V3 } from "../src/model/geom";
import { meshOf, type MeshShape, type ProfileShape } from "./model";

/**
 * A solid from a 3D merge or cut that is still a straight extrusion: only two flat caps, parallel, and sides square to them. It goes back to being an outline on a plane plus a
 * thickness, so it gets corner anchors, rounding and raising like any drawn shape. When the outline falls into
 * pieces (two blocks left touching only at a corner) each piece becomes its own shape; the first keeps the solid's id
 * and name, the others take new ids. Anything else stays a solid (null).
 */
const EPS = 1e-3;

export function asProfiles(s: MeshShape, nextId: () => number): ProfileShape[] | null {
  if (s.repeat || s.repeats?.length) return null;                                                   // its copies are drawn from it: leave it whole
  const faces = meshOf(s).faces.filter((f) => f.outer.length >= 3);
  if (!faces.length) return null;
  // the extrusion direction: that of the largest face, pointing up where it can (shapes rise from the floor)
  const area = (r: V3[]) => { let a: V3 = [0, 0, 0]; for (let i = 0; i < r.length; i++) { const c = cross(r[i], r[(i + 1) % r.length]); a = [a[0] + c[0], a[1] + c[1], a[2] + c[2]]; } return Math.hypot(...a) / 2; };
  const big = faces.reduce((m, f) => (area(f.outer) > area(m.outer) ? f : m));
  let n = norm(big.n);
  if (n[2] < -EPS || (Math.abs(n[2]) <= EPS && (n[1] > EPS || (Math.abs(n[1]) <= EPS && n[0] < -EPS)))) n = [-n[0], -n[1], -n[2]];
  const caps = faces.filter((f) => Math.abs(Math.abs(dot(norm(f.n), n)) - 1) < EPS);
  if (faces.some((f) => !caps.includes(f) && Math.abs(dot(norm(f.n), n)) > EPS)) return null;   // a slanted side
  const level = (f: { outer: V3[] }) => dot(f.outer[0], n);
  const levels = [...new Set(caps.map((f) => Math.round(level(f) * 1e3) / 1e3))].sort((a, b) => a - b);
  if (levels.length !== 2) return null;                                        // a step: more than one height
  const [d0, d1] = levels;
  const bottom = caps.filter((f) => Math.abs(level(f) - d0) < 2e-3);
  if (bottom.some((f) => dot(norm(f.n), n) > 0)) return null;
  // the plane: on the bottom cap, its axes the world's own where they lie in it (as drawn shapes have them)
  const axes: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const ref = axes.reduce((m, a) => (Math.abs(dot(a, n)) < Math.abs(dot(m, n)) - 1e-9 ? a : m));
  const u = norm(sub(ref, [n[0] * dot(ref, n), n[1] * dot(ref, n), n[2] * dot(ref, n)])), v = cross(n, u);
  const o: V3 = [n[0] * d0, n[1] * d0, n[2] * d0];
  const to2 = (p: V3): [number, number] => [dot(sub(p, o), u), dot(sub(p, o), v)];
  const rings = bottom.map((f) => [f.outer, ...f.holes].map((r) => { const q = r.map(to2); return [...q, q[0]]; })) as polygonClipping.Polygon[];
  const [first, ...rest] = rings;
  const merged = polygonClipping.union(first, ...rest);
  const clean = (r: polygonClipping.Ring) => simplify(r.slice(0, -1).map(([x, y]) => [x, y] as V2));
  const pieces = merged.map((poly) => poly.map(clean)).filter(([outer]) => outer.length >= 3);
  if (!pieces.length) return null;
  const plane: Plane = { o, u, v, n };
  return pieces.map(([outer, ...holes], i) => ({
    id: i === 0 ? s.id : nextId(), kind: "profile", profile: { outer, holes: holes.filter((h) => h.length >= 3) }, plane, thickness: d1 - d0, radius: 0,
    ...(s.ghost ? { ghost: true } : {}), ...(s.name && i === 0 ? { name: s.name } : {}), ...(s.hidden ? { hidden: true } : {}), ...(s.locked ? { locked: true } : {}),
  }));
}

/** A ring without repeated points or points in the middle of a straight edge (a boolean leaves those). */
function simplify(r: V2[]): V2[] {
  let out = r.filter((p, i) => Math.hypot(p[0] - r[(i + r.length - 1) % r.length][0], p[1] - r[(i + r.length - 1) % r.length][1]) > 1e-6);
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], p = out[i], b = out[(i + 1) % out.length];
      const c = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]), l = Math.hypot(p[0] - a[0], p[1] - a[1]) * Math.hypot(b[0] - p[0], b[1] - p[1]);
      if (Math.abs(c) <= 1e-6 * (l || 1)) { out = out.filter((_, k) => k !== i); changed = true; break; }
    }
  }
  return out;
}
