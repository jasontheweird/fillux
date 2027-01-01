import type { Projector } from "../src/core/iso";
import { add, ellipseRing, rectRing, type Plane, type V2, type V3 } from "../src/model/geom";
import type { Axis } from "./align";

/** Small pieces the editor's drags share, with no editor state: Smart Guides' reach, screen directions, raising, outlines. */
/** The world axes a plane moves along, each with how far Smart Guides reach along it (`snapPx` on screen). */
export function reachIn(P: Projector, pl: Plane, snapPx: number): Array<[Axis, number]> {
  const o = P(0, 0, 0), out: Array<[Axis, number]> = [];
  for (const a of [0, 1, 2] as Axis[]) {
    if (Math.abs(pl.n[a]) > 0.5) continue;                                    // across the plane: the drag cannot move that way
    const q = P(a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0), l = Math.hypot(q[0] - o[0], q[1] - o[1]);
    if (l > 1e-6) out.push([a, snapPx / l]);
  }
  return out;
}
export const scale3 = (v: V3, k: number): V3 => [v[0] * k, v[1] * k, v[2] * k];
/** Where one unit along w (from o) lands on screen, relative to o. */
export function onScreen(P: Projector, o: V3, w: V3): V2 {
  const a = P(...o), b = P(...add(o, w));
  return [b[0] - a[0], b[1] - a[1]];
}
/** A thickness raised by dt from t0, never below flat; snapped to whole grid steps when asked. */
export function raised(t0: number, dt: number, snap: boolean, grid: number): number {
  const t = t0 + dt;
  return Math.max(0, snap && Math.abs(dt) > 1e-9 ? Math.round(t / grid) * grid : t);
}

/** The outline for a drag from a to b on the drawing plane (an ellipse when `round`). Shift keeps it square or round; Alt (Option) draws from the centre. */
export function ringFor(a: V2, b: V2, square: boolean, fromCentre: boolean, round: boolean): V2[] | null {
  let w = b[0] - a[0], h = b[1] - a[1];
  if (square) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
  if (Math.abs(w) < 1 || Math.abs(h) < 1) return null;
  const cx = fromCentre ? a[0] : a[0] + w / 2, cy = fromCentre ? a[1] : a[1] + h / 2, aw = Math.abs(w) * (fromCentre ? 2 : 1), ah = Math.abs(h) * (fromCentre ? 2 : 1);
  if (round) return ellipseRing(cx, cy, aw / 2, ah / 2);
  return rectRing(cx, cy, aw, ah);
}
