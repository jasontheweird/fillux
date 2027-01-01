import type { Projector } from "../src/core/iso";
import { inPolygon, cross, norm, type V2, type V3 } from "../src/model/geom";
import { planePoint, screenToPlane, type ProfileShape, type Shape } from "./model";
import { axisTurn, rotateShapeBy, snapped } from "./rotate";
import { outlinePlane } from "./taper";
import { isText, onPlane, sizeOf } from "./text-box";

/**
 * Turning a shape by hand from just outside one of its corners, as in Illustrator and Figma: it turns
 * in its own plane about the middle of its box. Shift: 15° steps. R (rotate-ui.ts) turns it every way in 3D.
 */
const NEAR = 8, FAR = 24, MAX_CORNERS = 16;                                     // px from the corner: closer is its handle
type Box = { corners: V2[]; middle: V2 };

/** The corners one turns by (on the shape's plane): a text's box, a polygon's own corners, a curve's box. */
function boxOf(s: ProfileShape): Box {
  const ring = s.profile.outer;
  let corners: V2[];
  if (isText(s)) { const { w, h } = sizeOf(s), x = w / (s.text.stretch ?? 1); corners = ([[0, 0], [x, 0], [x, h], [0, h]] as V2[]).map((q) => onPlane(s.text, q)); }
  else if (!s.path && ring.length <= MAX_CORNERS) corners = ring;
  else { const xs = ring.map((q) => q[0]), ys = ring.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; }
  const mid = (k: 0 | 1) => (Math.min(...corners.map((q) => q[k])) + Math.max(...corners.map((q) => q[k]))) / 2;
  return { corners, middle: [mid(0), mid(1)] };
}
/** The pointer's direction from the middle, read on the shape's plane (radians); null when the plane is seen edge-on. */
function wayOf(s: ProfileShape, middle: V2, P: Projector, p: V2): number | null {
  const q = screenToPlane(P, outlinePlane(s), ...p);
  return q && Math.atan2(q[1] - middle[1], q[0] - middle[0]);
}

export type CornerTurn = { from: ProfileShape; middle: V2; way: number };
/** A turn begun at `p`, when it lies just outside a corner of the shape; null elsewhere. */
export function cornerTurnAt(s: Shape | null, P: Projector, p: V2): CornerTurn | null {
  if (!s || s.kind !== "profile" || s.ball || s.locked) return null;
  const { corners, middle } = boxOf(s), pl = outlinePlane(s), on = corners.map((q) => P(...planePoint(pl, q)).slice(0, 2) as V2);
  const d = Math.min(...on.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
  if (d < NEAR || d > FAR || inPolygon(on, p)) return null;
  const way = wayOf(s, middle, P, p);
  return way === null ? null : { from: s, middle, way };
}
/** The shape with the pointer now at `p`, and how far it has turned (degrees, as seen: clockwise is plus). */
export function turnedTo(t: CornerTurn, P: Projector, p: V2, step: boolean): { s: ProfileShape; deg: number } | null {
  const now = wayOf(t.from, t.middle, P, p);
  if (now === null) return null;
  const by = snapped(Math.atan2(Math.sin(now - t.way), Math.cos(now - t.way)), step), pl = t.from.plane, axis: V3 = norm(cross(pl.u, pl.v));
  const o = P(...pl.o), u = P(...planePoint(pl, [1, 0])), v = P(...planePoint(pl, [0, 1])), seen = (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]) > 0 ? 1 : -1;
  return { s: rotateShapeBy(t.from, axisTurn(axis, by), planePoint(pl, t.middle)) as ProfileShape, deg: Math.round(((by * 180) / Math.PI) * seen) || 0 };
}
