import { meshPoints, type V3 } from "../src/model/geom";
import { meshOf, translate, type Shape } from "./model";

/**
 * Illustrator's alignment, in 3D: the Align panel (align and distribute along the world's X, Y and
 * Z), the key object (one selected shape stays put and the others line up on it) and Smart Guides (a moved or drawn
 * shape snaps to where another shape starts, ends or has its centre, with a guide line showing what it lined up with).
 */
export type Axis = 0 | 1 | 2;
export type Where = "min" | "mid" | "max";
export type Bounds = { min: V3; max: V3 };
export type Guide = { from: V3; to: V3 };

export function boundsOf(s: Shape): Bounds {
  const pts = meshPoints(meshOf(s));
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], p[a]); max[a] = Math.max(max[a], p[a]); }
  return { min, max };
}
export function unionOf(bs: readonly Bounds[]): Bounds {
  const min = [0, 1, 2].map((a) => Math.min(...bs.map((b) => b.min[a]))) as V3, max = [0, 1, 2].map((a) => Math.max(...bs.map((b) => b.max[a]))) as V3;
  return { min, max };
}
const at = (b: Bounds, a: Axis, w: Where) => (w === "min" ? b.min[a] : w === "max" ? b.max[a] : (b.min[a] + b.max[a]) / 2);
const along = (a: Axis, t: number): V3 => [a === 0 ? t : 0, a === 1 ? t : 0, a === 2 ? t : 0];

/**
 * The shapes lined up along one axis: their start, centre or end on the key object's, or (with no key) on the whole
 * selection's. The key object itself never moves.
 */
export function alignShapes(shapes: readonly Shape[], a: Axis, w: Where, keyId: number | null = null): Shape[] {
  const bs = shapes.map(boundsOf), key = shapes.findIndex((s) => s.id === keyId);
  const target = at(key >= 0 ? bs[key] : unionOf(bs), a, w);
  return shapes.map((s, i) => (i === key ? s : translate(s, along(a, target - at(bs[i], a, w)))));
}

/**
 * Align to the origin. Along X or Y the start, centre or end of each shape goes onto the axis line through the
 * origin. Along Z the floor is the reference: bottom stands each shape on the floor; middle and top line them up as if
 * they all stood on the floor, on the tallest one's middle or top. Works on one shape too.
 */
export function alignToOrigin(shapes: readonly Shape[], a: Axis, w: Where): Shape[] {
  const bs = shapes.map(boundsOf);
  if (a !== 2) return shapes.map((s, i) => translate(s, along(a, -at(bs[i], a, w))));
  const tallest = Math.max(...bs.map((b) => b.max[2] - b.min[2])), target = w === "min" ? 0 : w === "mid" ? tallest / 2 : tallest;
  return shapes.map((s, i) => translate(s, along(2, target - at(bs[i], 2, w))));
}

/**
 * Distribute spacing: equal gaps between the shapes along one axis, in their order along it. With no key the first and
 * last stay where they are; with a key, the key stays and the others keep the gap the key has to its nearest neighbour.
 */
export function distributeShapes(shapes: readonly Shape[], a: Axis, keyId: number | null = null): Shape[] {
  if (shapes.length < 3 && keyId === null) return [...shapes];
  const bs = shapes.map(boundsOf), order = [...shapes.keys()].sort((i, j) => at(bs[i], a, "mid") - at(bs[j], a, "mid"));
  const size = (i: number) => bs[i].max[a] - bs[i].min[a];
  const key = order.findIndex((i) => shapes[i].id === keyId);
  let start: number, gap: number, from: number;
  if (key >= 0) {
    // the gap the key has to the shape before it (or after it, when the key comes first) is kept everywhere
    const k = order[key], nb = order[key > 0 ? key - 1 : key + 1];
    if (nb === undefined) return [...shapes];
    gap = key > 0 ? bs[k].min[a] - bs[nb].max[a] : bs[nb].min[a] - bs[k].max[a];
    from = key; start = bs[k].min[a];
  } else {
    const total = order.reduce((t, i) => t + size(i), 0), span = bs[order[order.length - 1]].max[a] - bs[order[0]].min[a];
    gap = (span - total) / (order.length - 1); from = 0; start = bs[order[0]].min[a];
  }
  // where each shape starts: walk out both ways from the shape that stays
  const lo = new Map<number, number>([[order[from], start]]);
  for (let j = from + 1; j < order.length; j++) lo.set(order[j], lo.get(order[j - 1])! + size(order[j - 1]) + gap);
  for (let j = from - 1; j >= 0; j--) lo.set(order[j], lo.get(order[j + 1])! - gap - size(order[j]));
  return shapes.map((s, i) => translate(s, along(a, lo.get(i)! - bs[i].min[a])));
}

/**
 * Smart Guides for a moving box: on each axis given (with its snap distance in world units), the nearest of the box's
 * start, centre and end that lands within reach of another box's start, centre or end snaps onto it. Returns the
 * snapped move and a guide for each snap, from the other box to the moving one.
 */
export function snapMove(moving: Bounds, others: readonly Bounds[], d: V3, reach: ReadonlyArray<[Axis, number]>): { d: V3; guides: Guide[] } {
  const out: V3 = [...d], hits: Array<{ a: Axis; o: Bounds; v: number }> = [];
  for (const [a, tol] of reach) {
    let best: { off: number; o: Bounds; v: number } | null = null;
    for (const w of ["min", "mid", "max"] as Where[]) {
      const m = at(moving, a, w) + d[a];
      for (const o of others) for (const ow of ["min", "mid", "max"] as Where[]) {
        const v = at(o, a, ow), off = v - m;
        if (Math.abs(off) <= tol && (!best || Math.abs(off) < Math.abs(best.off))) best = { off, o, v };
      }
    }
    if (best) { out[a] += best.off; hits.push({ a, o: best.o, v: best.v }); }
  }
  // each guide runs from the other box to where the moving box lands, through the line-up both share
  const end = moved(moving, out);
  return { d: out, guides: hits.map((h) => ({ from: centreAt(h.o, h.a, h.v), to: centreAt(end, h.a, h.v) })) };
}

/** Smart Guides for a single point (a corner while drawing): the same snapping, onto the other boxes' starts, centres and ends. */
export function snapPoint(p: V3, others: readonly Bounds[], reach: ReadonlyArray<[Axis, number]>): { p: V3; guides: Guide[] } {
  const r = snapMove({ min: p, max: p }, others, [0, 0, 0], reach);
  return { p: [p[0] + r.d[0], p[1] + r.d[1], p[2] + r.d[2]], guides: r.guides };
}

const centre = (b: Bounds): V3 => [0, 1, 2].map((a) => (b.min[a] + b.max[a]) / 2) as V3;
const centreAt = (b: Bounds, a: Axis, v: number): V3 => { const c = centre(b); c[a] = v; return c; };
const moved = (b: Bounds, d: V3): Bounds => ({ min: [b.min[0] + d[0], b.min[1] + d[1], b.min[2] + d[2]], max: [b.max[0] + d[0], b.max[1] + d[1], b.max[2] + d[2]] });
