import type { Projector } from "../src/core/iso";
import { cross, dot, norm, sub, type Plane, type V2, type V3 } from "../src/model/geom";
import { planePoint, screenToPlane } from "./model";
import type { Builder3 } from "./shape-builder";

/**
 * Hit tests on screen, with no editor state: outlines as path strings, a point inside one or near one (a shape seen
 * edge-on is only a line), a selection box touching one, and the Shape Builder's 3D cell under the pointer.
 */
export const ringsOf = (d: string) => d.split("M").filter(Boolean).map((sub) => sub.replace("Z", "").split("L").map((q) => q.trim().split(" ").map(Number)));
export const EDGE_PICK_PX = 5;
/** Whether a point is within `tol` pixels of a closed outline (a shape seen edge-on is only a line). */
export function nearRing(r: number[][], x: number, y: number, tol: number): boolean {
  return r.some((a, i) => {
    const b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0;
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) <= tol;
  });
}
export function inRing(r: number[][], x: number, y: number) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; }
  return c;
}
/** Whether a screen box touches any of these outlines (a corner inside, an outline point inside, or edges crossing). */
export function touchesBox(rings: number[][][], a: V2, b: V2): boolean {
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  const box = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const cross = (p: number[], q: number[], r: number[], s: number[]) => {
    const o = (u: number[], v: number[], w: number[]) => Math.sign((v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]));
    return o(p, q, r) !== o(p, q, s) && o(r, s, p) !== o(r, s, q);
  };
  return rings.some((r) =>
    r.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1) ||
    box.some(([x, y]) => inRing(r, x, y)) ||
    r.some((p, i) => box.some((c, j) => cross(p, r[(i + 1) % r.length], c, box[(j + 1) % 4]))));
}

/** Each cell face's plane and outline in that plane, worked out once per set of cells. */
const cellFaces = new WeakMap<Builder3, Array<Array<{ pl: Plane; outer: number[][]; holes: number[][][] }>>>();
/** The cell whose face is nearest to the viewer under a screen point. */
export function cellAt([x, y]: V2, b: Builder3, P: Projector, toward: V3): number {
  let faces = cellFaces.get(b);
  if (!faces) {
    faces = b.cells.map((c) => c.mesh.faces.map((f) => {
      const u = norm(sub(f.outer[1], f.outer[0])), pl: Plane = { o: f.outer[0], u, v: cross(f.n, u), n: f.n };
      const flat = (r: V3[]) => r.map((p) => { const w = sub(p, pl.o); return [dot(w, pl.u), dot(w, pl.v)]; });
      return { pl, outer: flat(f.outer), holes: f.holes.map(flat) };
    }));
    cellFaces.set(b, faces);
  }
  let best = -1, depth = -Infinity;
  faces.forEach((fs, i) => {
    for (const f of fs) {
      const q = screenToPlane(P, f.pl, x, y);
      if (!q || !inRing(f.outer, q[0], q[1]) || f.holes.some((h) => inRing(h, q[0], q[1]))) continue;
      const d = dot(planePoint(f.pl, q), toward);
      if (d > depth) { depth = d; best = i; }
    }
  });
  return best;
}
