import { dot, meshPoints, norm, type Mesh, type V3 } from "./geom";

/**
 * The order parts are painted in, far to near. Sorting by each part's middle fails when a big part holds small ones: the rail's middle
 * is nearer than the tiles at its far end. Instead, two parts whose boxes are apart along an axis (a tile standing on the
 * rail's top, a block beside another) are ordered by that axis: the one on the viewer's side is painted later. The
 * remaining ties (parts whose boxes cross, or on one plane) go by their middles, then by `tie` (the layer order).
 * Flat shapes lying on one plane have no depth between them, however the plane leans: they go by `tie` alone.
 * `overlap`, when given, says whether two parts can cover each other on screen; only those are ordered so.
 */
type Box = { lo: V3; hi: V3; mid: number };
const EPS = 1e-3;

export function depthOrder(meshes: readonly Mesh[], view: V3, tie: (a: number, b: number) => number = (a, b) => a - b, overlap?: (a: number, b: number) => boolean): number[] {
  const boxes = meshes.map((m) => boxOf(m, view)), planes = meshes.map(planeOf);
  const n = meshes.length, before: number[][] = Array.from({ length: n }, () => []), ins = new Array<number>(n).fill(0);
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    if (!boxes[a] || !boxes[b] || (overlap && !overlap(a, b))) continue;
    const s = onePlane(planes[a], planes[b]) ? tie(a, b) : behind(boxes[a]!, boxes[b]!, view);
    if (s === 0) continue;
    const [far, near] = s < 0 ? [a, b] : [b, a];
    before[far].push(near); ins[near]++;
  }
  // far to near: of the parts nothing still has to come before, the farthest by its middle (then `tie`)
  const rank = (a: number, b: number) => { const da = boxes[a]?.mid ?? -Infinity, db = boxes[b]?.mid ?? -Infinity; return Math.abs(da - db) > 1e-6 ? da - db : tie(a, b); };
  const out: number[] = [], done = new Array<boolean>(n).fill(false);
  while (out.length < n) {
    let pick = -1;
    for (let i = 0; i < n; i++) if (!done[i] && ins[i] === 0 && (pick < 0 || rank(i, pick) < 0)) pick = i;
    if (pick < 0) for (let i = 0; i < n; i++) if (!done[i] && (pick < 0 || rank(i, pick) < 0)) pick = i;   // a loop of parts: break it at the farthest
    done[pick] = true; out.push(pick);
    for (const j of before[pick]) ins[j]--;
  }
  return out;
}

/** -1: a is behind b; 1: b is behind a; 0: their boxes do not say (they cross, or the axes disagree). */
function behind(a: Box, b: Box, view: V3): number {
  let vote = 0;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(view[k]) < 1e-9) continue;
    const aBelow = a.hi[k] <= b.lo[k] + EPS, bBelow = b.hi[k] <= a.lo[k] + EPS;
    if (aBelow === bBelow) continue;                                     // they cross on this axis (or both are flat on one plane)
    const v = (aBelow ? -1 : 1) * Math.sign(view[k]);                    // lower along an axis that points to the viewer: behind
    if (vote && v !== vote) return 0;
    vote = v;
  }
  return vote;
}

/** The plane a flat mesh lies on (its normal and distance), or null for a solid. */
function planeOf(m: Mesh): { n: V3; d: number } | null {
  if (!m.faces.length) return null;
  const n = norm(m.faces[0].n), d = dot(n, m.faces[0].outer[0]);
  return m.faces.every((f) => f.outer.every((p) => Math.abs(dot(n, p) - d) < EPS)) ? { n, d } : null;
}
const onePlane = (a: ReturnType<typeof planeOf>, b: ReturnType<typeof planeOf>): boolean => {
  if (!a || !b) return false;
  const c = dot(a.n, b.n);
  return Math.abs(Math.abs(c) - 1) < 1e-6 && Math.abs(a.d - Math.sign(c) * b.d) < EPS * 2;
};

function boxOf(m: Mesh, view: V3): Box | null {
  const pts = meshPoints(m);
  if (!pts.length) return null;
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  let mid = 0;
  for (const p of pts) { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } mid += p[0] * view[0] + p[1] * view[1] + p[2] * view[2]; }
  return { lo, hi, mid: mid / pts.length };
}

/** Whether two parts' boxes on screen meet (so one can cover the other), for depthOrder's `overlap`. */
export function screenOverlap(meshes: readonly Mesh[], P: (x: number, y: number, z: number) => [number, number]): (a: number, b: number) => boolean {
  const rects = meshes.map((m) => {
    const r = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of meshPoints(m)) { const [x, y] = P(p[0], p[1], p[2]); r[0] = Math.min(r[0], x); r[1] = Math.min(r[1], y); r[2] = Math.max(r[2], x); r[3] = Math.max(r[3], y); }
    return r;
  });
  return (a, b) => rects[a][0] < rects[b][2] && rects[b][0] < rects[a][2] && rects[a][1] < rects[b][3] && rects[b][1] < rects[a][3];
}
