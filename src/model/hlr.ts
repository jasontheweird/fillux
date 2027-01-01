import { towardViewer, type Camera, type Projector } from "../core/iso";
import { dot, sub, type Face, type Mesh, type V3 } from "./geom";

/**
 * Hidden-line drawing for any set of solids.
 * Candidate lines are the mesh edges that matter to a line drawing: silhouettes (a face toward the viewer next to one
 * turned away), creases (two visible faces meeting at a real corner, not the small steps of a rounded corner), and the
 * corner lines a mesh asks for, and its free lines (wires). Each is drawn once and cut where any nearer visible face covers it.
 */
export type Drawn = { lines: string; fill: string };
type PFace = { mesh: number; idx: number; f: Face; front: boolean; outer: number[][]; holes: number[][][]; box: [number, number, number, number] };

const CREASE = Math.cos((28 * Math.PI) / 180);
const r2 = (n: number) => Math.round(n * 100) / 100;
const key = (p: V3) => `${p[0].toFixed(3)},${p[1].toFixed(3)},${p[2].toFixed(3)}`;
const ekey = (a: V3, b: V3) => { const ka = key(a), kb = key(b); return ka < kb ? ka + "|" + kb : kb + "|" + ka; };

function inRing(r: number[][], x: number, y: number) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const inFace = (f: PFace, x: number, y: number) =>
  x >= f.box[0] && x <= f.box[2] && y >= f.box[1] && y <= f.box[3] && inRing(f.outer, x, y) && !f.holes.some((h) => inRing(h, x, y));

/**
 * `stack`: meshes come in layer order (later = on top), and where two lie on the same plane the upper one hides the
 * lower one's lines under it (the editor's Arrange). Off by default, so library figures draw as before.
 */
export function drawMeshes(P: Projector, C: Camera, meshes: readonly Mesh[], step = 0.8, opts: { stack?: boolean } = {}): Drawn[] {
  const view = towardViewer(C);
  const faces: PFace[] = [];
  meshes.forEach((m, mi) => m.faces.forEach((f, idx) => {
    const outer = f.outer.map((p) => P(...p)), holes = f.holes.map((h) => h.map((p) => P(...p)));
    const xs = outer.map((p) => p[0]), ys = outer.map((p) => p[1]);
    faces.push({ mesh: mi, idx, f, front: dot(f.n, view) > 1e-6, outer, holes, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  }));

  // edges, by mesh: which faces share them
  const out: Drawn[] = meshes.map(() => ({ lines: "", fill: "" }));
  meshes.forEach((m, mi) => {
    const own = faces.filter((f) => f.mesh === mi);
    const edges = new Map<string, { a: V3; b: V3; faces: PFace[] }>();
    // a boolean leaves T-junctions (a long edge on one face, the same line in pieces on its neighbour): cut every
    // edge at the mesh's points that lie on it, so both sides share the same short edges
    const split = edgeSplitter(m);
    for (const pf of own) for (const ring of [pf.f.outer, ...pf.f.holes]) for (let i = 0; i < ring.length; i++) {
      const pts = split(ring[i], ring[(i + 1) % ring.length]);
      for (let j = 0; j + 1 < pts.length; j++) {
        const a = pts[j], b = pts[j + 1], k = ekey(a, b);
        const e = edges.get(k) ?? { a, b, faces: [] };
        e.faces.push(pf); edges.set(k, e);
      }
    }
    const forced = new Set(m.corners.map(([a, b]) => ekey(a, b)));
    // a forced corner line is the edge between two side faces at that profile vertex
    const segs: string[] = [];
    for (const [k, e] of edges) {
      const fs = e.faces, fronts = fs.filter((f) => f.front);
      if (!fronts.length) continue;
      let draw = false;
      if (fs.length === 1) draw = !insideCoplanar(e.a, e.b, fs[0], own);       // an open boundary, unless a coplanar piece continues past it
      else if (fronts.length < fs.length) draw = true;                         // a silhouette
      else if (forced.has(k)) draw = true;                                     // a corner line (E5)
      else if (dot(fs[0].f.n, fs[1].f.n) < CREASE) draw = true;               // a crease
      if (!draw) continue;
      segs.push(...visibleRuns(P, view, e.a, e.b, fs, faces, step, opts.stack ? mi : -1));
    }
    // free lines (the Line tool): drawn wherever no nearer face of any solid covers them
    for (const [a, b] of m.wires ?? []) segs.push(...visibleRuns(P, view, a, b, [], faces, step, opts.stack ? mi : -1));
    out[mi].lines = segs.join("");
    out[mi].fill = own.filter((f) => f.front).map((f) => "M" + f.outer.map((p) => r2(p[0]) + " " + r2(p[1])).join("L") + "Z").join("");
  });
  return out;
}

/** The parts of edge a–b that no nearer visible face covers, as path segments; with `layer` (>= 0), a coplanar face of a later mesh covers too. */
function visibleRuns(P: Projector, view: V3, a: V3, b: V3, own: PFace[], faces: PFace[], step: number, layer = -1): string[] {
  const pa = P(...a), pb = P(...b), L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
  const n = Math.max(1, Math.ceil(L / step));
  const minx = Math.min(pa[0], pb[0]), maxx = Math.max(pa[0], pb[0]), miny = Math.min(pa[1], pb[1]), maxy = Math.max(pa[1], pb[1]);
  const near = faces.filter((f) => f.front && !own.includes(f) && f.box[0] <= maxx && f.box[2] >= minx && f.box[1] <= maxy && f.box[3] >= miny);
  const seen: boolean[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, p: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const s = P(...p);
    seen.push(!near.some((f) => {
      if (!inFace(f, s[0], s[1])) return false;
      const ahead = dot(f.f.n, sub(f.f.outer[0], p)) / dot(f.f.n, view);
      return ahead > 1e-3 || (layer >= 0 && f.mesh > layer && Math.abs(ahead) <= 1e-3);
    }));
  }
  const runs: string[] = [];
  let start = -1;
  for (let i = 0; i <= n + 1; i++) {
    const v = i <= n && seen[i];
    if (v && start < 0) start = i;
    if (!v && start >= 0) {
      const end = i - 1;
      if (end > start) {
        const q0 = [pa[0] + (pb[0] - pa[0]) * (start / n), pa[1] + (pb[1] - pa[1]) * (start / n)];
        const q1 = [pa[0] + (pb[0] - pa[0]) * (end / n), pa[1] + (pb[1] - pa[1]) * (end / n)];
        runs.push(`M${r2(q0[0])} ${r2(q0[1])}L${r2(q1[0])} ${r2(q1[1])}`);
      }
      start = -1;
    }
  }
  return runs;
}

/**
 * After a 3D merge a flat face may come back in pieces that do not share whole edges (T-junctions). An edge of one
 * piece that has a coplanar piece of the same solid just across it is a seam, not an edge: test a point a hair outside.
 */
function insideCoplanar(a: V3, b: V3, face: PFace, own: PFace[]): boolean {
  const n = face.f.n, d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  // the side of the edge away from this face: the cross of the edge with the normal, checked against the face's centre
  const c = face.f.outer.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]] as V3, [0, 0, 0] as V3).map((x) => x / face.f.outer.length) as V3;
  let out: V3 = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]];
  const m: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  if (dot(out, sub(c, m)) > 0) out = [-out[0], -out[1], -out[2]];
  const l = Math.hypot(out[0], out[1], out[2]) || 1, eps = 1e-3;
  const q: V3 = [m[0] + (out[0] / l) * eps, m[1] + (out[1] / l) * eps, m[2] + (out[2] / l) * eps];
  return own.some((g) => g !== face && dot(g.f.n, n) > 0.9999 && Math.abs(dot(g.f.n, sub(q, g.f.outer[0]))) < 1e-3 && inPlane(g.f, q));
}
/** Is a point (already on the face's plane) inside the face? Tested in the plane's own 2D frame. */
function inPlane(f: Face, q: V3): boolean {
  const n = f.n, ax: V3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u: V3 = [n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2], n[0] * ax[1] - n[1] * ax[0]];
  const v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const to2 = (p: V3) => [dot(p, u), dot(p, v)];
  const [x, y] = to2(q);
  return inRing(f.outer.map(to2), x, y) && !f.holes.some((h) => inRing(h.map(to2), x, y));
}

/**
 * Cuts an edge a–b at every point of the mesh lying on it (strictly between a and b), in order from a. Points are
 * sorted by x once per mesh, so each edge only looks at the points inside its own x range.
 */
function edgeSplitter(m: Mesh): (a: V3, b: V3) => V3[] {
  const seen = new Map<string, V3>();
  for (const f of m.faces) for (const r of [f.outer, ...f.holes]) for (const p of r) seen.set(key(p), p);
  const pts = [...seen.values()].sort((p, q) => p[0] - q[0]), xs = pts.map((p) => p[0]);
  const lower = (x: number) => { let lo = 0, hi = xs.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (xs[mid] < x) lo = mid + 1; else hi = mid; } return lo; };
  const EPS = 1e-4;
  return (a, b) => {
    const d = sub(b, a), L2 = dot(d, d);
    if (L2 < 1e-12) return [a, b];
    const x0 = Math.min(a[0], b[0]) - EPS, x1 = Math.max(a[0], b[0]) + EPS, on: Array<{ t: number; p: V3 }> = [];
    for (let i = lower(x0); i < pts.length && xs[i] <= x1; i++) {
      const p = pts[i], w = sub(p, a), t = dot(w, d) / L2;
      if (t <= 1e-6 || t >= 1 - 1e-6) continue;
      const c: V3 = [w[0] - d[0] * t, w[1] - d[1] * t, w[2] - d[2] * t];
      if (dot(c, c) < EPS * EPS) on.push({ t, p });
    }
    return [a, ...on.sort((u, v) => u.t - v.t).map((q) => q.p), b];
  };
}
