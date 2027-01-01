import type { PathRing, ShapePath } from "./bezier";
import type { Profile, V2 } from "../src/model/geom";

/**
 * Illustrator's bounding box for shapes with no sharp corners (an ellipse): 8 handles on the box around the outline,
 * in the shape's own plane. A corner handle sizes both ways, a side handle one way; Shift keeps the proportions,
 * Alt (Option) sizes from the centre. The opposite side stays put otherwise.
 */
export type Box = { x0: number; y0: number; x1: number; y1: number };
/** Which handle: -1, 0 or 1 along each axis (0 = the middle of a side). */
export type Handle = [number, number];

const MIN_SIZE = 1;

export function boxOf(r: readonly V2[]): Box {
  const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** The 8 handles: corners and side middles, as plane points. */
export function boxHandles(b: Box): Array<{ h: Handle; at: V2 }> {
  const out: Array<{ h: Handle; at: V2 }> = [];
  for (const hx of [-1, 0, 1]) for (const hy of [-1, 0, 1]) {
    if (!hx && !hy) continue;
    out.push({ h: [hx, hy], at: [hx < 0 ? b.x0 : hx > 0 ? b.x1 : (b.x0 + b.x1) / 2, hy < 0 ? b.y0 : hy > 0 ? b.y1 : (b.y0 + b.y1) / 2] });
  }
  return out;
}

/** The box after dragging handle h by d. */
export function resizeBox(b: Box, h: Handle, d: V2, keepRatio: boolean, fromCentre: boolean): Box {
  const w = b.x1 - b.x0, ht = b.y1 - b.y0, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const k = fromCentre ? 2 : 1;
  let nw = h[0] ? Math.max(MIN_SIZE, w + h[0] * d[0] * k) : w, nh = h[1] ? Math.max(MIN_SIZE, ht + h[1] * d[1] * k) : ht;
  if (keepRatio) {
    // the axis moved further (relative to its size) leads; a side handle drags the other axis along
    const sx = nw / w, sy = nh / ht, s = !h[0] ? sy : !h[1] ? sx : Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy;
    nw = Math.max(MIN_SIZE, w * s); nh = Math.max(MIN_SIZE, ht * s);
  }
  // the fixed point: the centre (Alt), else the opposite side or corner; a side handle with Shift grows about its own axis' middle
  const ax = fromCentre || !h[0] ? cx : h[0] > 0 ? b.x0 : b.x1, ay = fromCentre || !h[1] ? cy : h[1] > 0 ? b.y0 : b.y1;
  const place = (anchor: number, size: number, dir: number, centred: boolean) => (centred ? [anchor - size / 2, anchor + size / 2] : dir > 0 ? [anchor, anchor + size] : [anchor - size, anchor]);
  const [x0, x1] = place(ax, nw, h[0], fromCentre || !h[0]), [y0, y1] = place(ay, nh, h[1], fromCentre || !h[1]);
  return { x0, y0, x1, y1 };
}

/** The profile mapped from one box onto another. */
export function scaleProfile(p: Profile, from: Box, to: Box): Profile {
  const sx = (to.x1 - to.x0) / (from.x1 - from.x0 || 1), sy = (to.y1 - to.y0) / (from.y1 - from.y0 || 1);
  const map = (r: V2[]) => r.map(([x, y]) => [to.x0 + (x - from.x0) * sx, to.y0 + (y - from.y0) * sy] as V2);
  return { outer: map(p.outer), holes: p.holes.map(map) };
}
/** The same for a shape with curves: its anchors and their handles. */
export function scalePath(p: ShapePath, from: Box, to: Box): ShapePath {
  const sx = (to.x1 - to.x0) / (from.x1 - from.x0 || 1), sy = (to.y1 - to.y0) / (from.y1 - from.y0 || 1), by = ([x, y]: V2): V2 => [x * sx, y * sy];
  const ring = (r: PathRing): PathRing => ({ ...r, anchors: r.anchors.map((a) => ({ ...a, p: [to.x0 + (a.p[0] - from.x0) * sx, to.y0 + (a.p[1] - from.y0) * sy], ...(a.in ? { in: by(a.in) } : {}), ...(a.out ? { out: by(a.out) } : {}) })) });
  return { outer: ring(p.outer), holes: p.holes.map(ring) };
}
