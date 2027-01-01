import type { V2 } from "../src/model/geom";

/**
 * Dragging a corner moves one of its two edges, never the point alone, so the shape is never skewed.
 * The edge is the one whose normal best matches the drag; it moves parallel to itself and its two ends slide along the
 * neighbouring edges, so every angle of the shape stays as it was.
 */

const norm2 = (v: V2): V2 => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
export const normalOf = (a: V2, b: V2): V2 => { const u = norm2([b[0] - a[0], b[1] - a[1]]); return [-u[1], u[0]]; };

/** Which edge a drag `d` from corner `i` moves: the edge ending at i ("prev", from i-1) or starting at i ("next", to i+1). */
export function edgeForDrag(ring: readonly V2[], i: number, d: V2): number {
  const n = ring.length, prev = (i + n - 1) % n;
  const np = normalOf(ring[prev], ring[i]), nn = normalOf(ring[i], ring[(i + 1) % n]);
  return Math.abs(d[0] * np[0] + d[1] * np[1]) >= Math.abs(d[0] * nn[0] + d[1] * nn[1]) ? prev : i;
}

/** How far a drag `d` moves edge j (from point j to j+1) along its normal. */
export function edgeShift(ring: readonly V2[], j: number, d: V2): number {
  const nrm = normalOf(ring[j], ring[(j + 1) % ring.length]);
  return d[0] * nrm[0] + d[1] * nrm[1];
}

/**
 * The ring with edge j moved by t along its normal. Its ends are where the moved edge's line meets the lines of the
 * edges before and after it; a neighbour parallel to the edge (no meeting point) just moves the end straight.
 * Returns null when the move would fold the shape over (its winding flips or it collapses).
 */
export function moveEdge(ring: readonly V2[], j: number, t: number): V2[] | null {
  const n = ring.length, a = ring[j], b = ring[(j + 1) % n], nrm = normalOf(a, b), u: V2 = [b[0] - a[0], b[1] - a[1]];
  const a2: V2 = [a[0] + nrm[0] * t, a[1] + nrm[1] * t], b2: V2 = [b[0] + nrm[0] * t, b[1] + nrm[1] * t];
  // the point where the line p + s·u meets the line through q and r
  const meet = (p: V2, q: V2, r: V2, fallback: V2): V2 => {
    const w: V2 = [r[0] - q[0], r[1] - q[1]], den = u[0] * w[1] - u[1] * w[0];
    if (Math.abs(den) < 1e-9 * Math.hypot(...u) * Math.hypot(...w)) return fallback;
    const s = ((q[0] - p[0]) * w[1] - (q[1] - p[1]) * w[0]) / den;
    return [p[0] + u[0] * s, p[1] + u[1] * s];
  };
  const out = ring.map((q) => [...q] as V2);
  out[j] = meet(a2, ring[(j + n - 1) % n], a, a2);
  out[(j + 1) % n] = meet(a2, b, ring[(j + 2) % n], b2);
  const area = (r: readonly V2[]) => r.reduce((s, p, k) => { const q = r[(k + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  const before = area(ring), after = area(out), e = out[(j + 1) % n], s0 = out[j];
  if ((e[0] - s0[0]) * u[0] + (e[1] - s0[1]) * u[1] <= 0) return null;                  // the edge shrank to nothing and turned round
  if (Math.sign(before) !== Math.sign(after) || Math.abs(after) < 1e-6 * Math.max(1, Math.abs(before))) return null;
  return out;
}
