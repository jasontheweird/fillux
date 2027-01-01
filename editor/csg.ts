/**
 * Solid booleans by BSP trees, after Evan Wallace's csg.js (MIT, 2011). Polygons are convex and planar; faces with
 * holes are triangulated first. Result polygons go back to the renderer, which hides the joints between coplanar
 * pieces, so a merged solid still draws one line per edge.
 */
import earcut from "earcut";
import { cross, dot, norm, sub, type Face, type Mesh, type V3 } from "../src/model/geom";

const EPS = 1e-5;
type Poly = { v: V3[]; n: V3; w: number };
const plane = (v: V3[], n?: V3): { n: V3; w: number } => {
  const nn = n ?? norm(cross(sub(v[1], v[0]), sub(v[2], v[0])));
  return { n: nn, w: dot(nn, v[0]) };
};
const flip = (p: Poly): Poly => ({ v: [...p.v].reverse(), n: [-p.n[0], -p.n[1], -p.n[2]], w: -p.w });
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function split(pl: { n: V3; w: number }, p: Poly, cf: Poly[], cb: Poly[], f: Poly[], b: Poly[]) {
  const COP = 0, FR = 1, BK = 2, SP = 3;
  let type = 0; const types: number[] = [];
  for (const v of p.v) { const t = dot(pl.n, v) - pl.w; const ty = t < -EPS ? BK : t > EPS ? FR : COP; type |= ty; types.push(ty); }
  if (type === COP) (dot(pl.n, p.n) > 0 ? cf : cb).push(p);
  else if (type === FR) f.push(p);
  else if (type === BK) b.push(p);
  else {
    const fv: V3[] = [], bv: V3[] = [];
    for (let i = 0; i < p.v.length; i++) {
      const j = (i + 1) % p.v.length, ti = types[i], tj = types[j], vi = p.v[i], vj = p.v[j];
      if (ti !== BK) fv.push(vi);
      if (ti !== FR) bv.push(vi);
      if ((ti | tj) === SP) { const t = (pl.w - dot(pl.n, vi)) / dot(pl.n, sub(vj, vi)); const v = lerp(vi, vj, t); fv.push(v); bv.push(v); }
    }
    if (fv.length >= 3) f.push({ v: fv, n: p.n, w: p.w });
    if (bv.length >= 3) b.push({ v: bv, n: p.n, w: p.w });
  }
}

class Node {
  pl: { n: V3; w: number } | null = null; front: Node | null = null; back: Node | null = null; polys: Poly[] = [];
  constructor(polys?: Poly[]) { if (polys) this.build(polys); }
  clone(): Node { const n = new Node(); n.pl = this.pl; n.front = this.front?.clone() ?? null; n.back = this.back?.clone() ?? null; n.polys = this.polys.map((p) => ({ ...p, v: [...p.v] })); return n; }
  invert() { this.polys = this.polys.map(flip); if (this.pl) this.pl = { n: [-this.pl.n[0], -this.pl.n[1], -this.pl.n[2]], w: -this.pl.w }; this.front?.invert(); this.back?.invert(); [this.front, this.back] = [this.back, this.front]; }
  clipPolygons(polys: Poly[]): Poly[] {
    if (!this.pl) return [...polys];
    let f: Poly[] = [], b: Poly[] = [];
    for (const p of polys) split(this.pl, p, f, b, f, b);
    if (this.front) f = this.front.clipPolygons(f);
    b = this.back ? this.back.clipPolygons(b) : [];
    return f.concat(b);
  }
  clipTo(bsp: Node) { this.polys = bsp.clipPolygons(this.polys); this.front?.clipTo(bsp); this.back?.clipTo(bsp); }
  all(): Poly[] { return [...this.polys, ...(this.front?.all() ?? []), ...(this.back?.all() ?? [])]; }
  build(polys: Poly[]) {
    if (!polys.length) return;
    if (!this.pl) this.pl = { n: polys[0].n, w: polys[0].w };
    const f: Poly[] = [], b: Poly[] = [];
    for (const p of polys) split(this.pl, p, this.polys, this.polys, f, b);
    if (f.length) (this.front ??= new Node()).build(f);
    if (b.length) (this.back ??= new Node()).build(b);
  }
}

/** A mesh as convex polygons: faces with holes are cut into triangles. */
export function toPolys(m: Mesh): Poly[] {
  const out: Poly[] = [];
  for (const f of m.faces) {
    if (!f.holes.length && isConvex(f.outer, f.n)) { const pl = plane(f.outer, f.n); out.push({ v: f.outer, n: pl.n, w: pl.w }); continue; }
    out.push(...triangulate(f));
  }
  return out;
}
function isConvex(r: V3[], n: V3) {
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], c = r[(i + 2) % r.length]; if (dot(cross(sub(b, a), sub(c, b)), n) < -1e-9) return false; }
  return true;
}
function triangulate(f: Face): Poly[] {
  // flatten onto the face's plane
  const n = f.n, ax: V3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], u = norm(cross(n, ax)), v = cross(n, u);
  const all = [f.outer, ...f.holes], flat: number[] = [], holes: number[] = [], pts: V3[] = [];
  all.forEach((r, i) => { if (i > 0) holes.push(pts.length); for (const p of r) { flat.push(dot(p, u), dot(p, v)); pts.push(p); } });
  const idx = earcut(flat, holes, 2), out: Poly[] = [];
  for (let i = 0; i < idx.length; i += 3) {
    let tri: V3[] = [pts[idx[i]], pts[idx[i + 1]], pts[idx[i + 2]]];
    if (dot(cross(sub(tri[1], tri[0]), sub(tri[2], tri[0])), n) < 0) tri = [tri[0], tri[2], tri[1]];
    out.push({ v: tri, n, w: dot(n, tri[0]) });
  }
  return out;
}
const fromPolys = (ps: Poly[]): Mesh => ({ faces: ps.map((p) => ({ outer: p.v, holes: [], n: p.n })), corners: [] });

export function csg(op: "union" | "subtract" | "intersect", a: Mesh, b: Mesh): Mesh {
  const A = new Node(toPolys(a)), B = new Node(toPolys(b));
  if (op === "union") { A.clipTo(B); B.clipTo(A); B.invert(); B.clipTo(A); B.invert(); A.build(B.all()); return fromPolys(A.all()); }
  if (op === "subtract") { A.invert(); A.clipTo(B); B.clipTo(A); B.invert(); B.clipTo(A); B.invert(); A.build(B.all()); A.invert(); return fromPolys(A.all()); }
  A.invert(); B.clipTo(A); B.invert(); A.clipTo(B); B.clipTo(A); A.build(B.all()); A.invert(); return fromPolys(A.all());
}
