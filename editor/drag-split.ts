import type { V2 } from "../src/model/geom";

/**
 * One handle drag can move a shape several ways at once: wider, deeper and taller together.
 * Each way the handle can go shows on screen as a direction (and its opposite, unless it only goes one way). The drag
 * falls between two neighbouring directions and is split into those two, the way an isometric grid is read: dragging
 * right-and-up along the screen moves the handle along the 3D direction that looks right-and-up. A drag that falls in
 * a gap of half a turn or more (some ways missing) follows the nearer direction alone.
 *
 * `dirs` are the screen directions of one unit along each way; the result is how many units to go along each.
 */
export function splitDrag(drag: V2, dirs: readonly V2[], oneWay: readonly boolean[] = []): number[] {
  const out = dirs.map(() => 0);
  if (Math.hypot(...drag) < 1e-9) return out;
  const ways = dirs.flatMap((s, i) => {
    if (Math.hypot(...s) < 1e-6) return [];                                    // seen end-on in this view: cannot be dragged
    return (oneWay[i] ? [1] : [1, -1]).map((k) => ({ i, k, s: [s[0] * k, s[1] * k] as V2, ang: Math.atan2(s[1] * k, s[0] * k) }));
  }).sort((a, b) => a.ang - b.ang);
  if (!ways.length) return out;
  const at = Math.atan2(drag[1], drag[0]), turn = 2 * Math.PI;
  for (let j = 0; j < ways.length; j++) {
    const A = ways[j], B = ways[(j + 1) % ways.length];
    let span = B.ang - A.ang, off = at - A.ang;
    if (span <= 1e-9) span += turn;
    if (off < 0) off += turn;
    if (off > span + 1e-9) continue;
    const det = A.s[0] * B.s[1] - A.s[1] * B.s[0];
    if (A.i !== B.i && span < Math.PI - 1e-6 && Math.abs(det) > 1e-3 * Math.hypot(...A.s) * Math.hypot(...B.s)) {
      out[A.i] += ((drag[0] * B.s[1] - drag[1] * B.s[0]) / det) * A.k;
      out[B.i] += ((A.s[0] * drag[1] - A.s[1] * drag[0]) / det) * B.k;
      return out;
    }
    const C = off < span / 2 ? A : B, l2 = C.s[0] ** 2 + C.s[1] ** 2;
    out[C.i] += (Math.max(0, drag[0] * C.s[0] + drag[1] * C.s[1]) / l2) * C.k;
    return out;
  }
  return out;
}
