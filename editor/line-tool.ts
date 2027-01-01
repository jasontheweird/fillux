import type { Camera, Projector } from "../src/core/iso";
import { meshPoints, type Plane, type V2, type V3 } from "../src/model/geom";
import { meshOf, planePoint, screenToPlane, type Doc, type MeshShape } from "./model";

/**
 * The Line tool, P: click point after point to draw straight lines joined end to end. A point near a
 * corner of any shape (its top corners too) takes that very corner, so lines join solid to solid; elsewhere it lies on
 * the drawing plane (on the grid with Snap to Grid). Shift: straight along X, Y or Z from the last point. Click the
 * first point again to close the line; Enter, a double-click or Esc ends it; Backspace takes the last point back.
 * A line is a solid with no faces, only free lines (wires): it moves, turns, groups, animates and exports like the
 * rest, and solids in front hide it as they hide their own edges.
 */
export type LineHost = {
  doc: () => Doc;
  setDoc: (d: Doc) => void;
  snapshot: () => void;
  render: () => void;
  say: (m: string) => void;
  cam: () => { P: Projector; C: Camera };
  plane: () => Plane;
  grid: () => number | null;                     // the grid step to snap to (null: off)
  select: (ids: Set<number>) => void;
};
type El = (tag: "path" | "circle", attrs: Record<string, string | number>) => Element;

const SNAP_PX = 9, DOUBLE_MS = 350;
const AXES: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export function lineTool(host: LineHost) {
  let points: V3[] = [], hover: { at: V3; corner: boolean } | null = null, lastPress = 0;

  /** Where a screen point lands: a shape's corner near it, else the drawing plane (or Shift: along an axis). */
  const pointAt = (p: V2, shift: boolean): { at: V3; corner: boolean } | null => {
    const { P } = host.cam();
    if (shift && points.length) return { at: alongAxis(P, points[points.length - 1], p), corner: false };
    let best: V3 | null = null, bestD = SNAP_PX;
    const corners = [...host.doc().shapes.filter((s) => !s.hidden).flatMap((s) => meshPoints(meshOf(s))), ...points];
    for (const q of corners) { const s = P(...q), d = Math.hypot(s[0] - p[0], s[1] - p[1]); if (d < bestD) { bestD = d; best = q; } }
    if (best) return { at: [...best] as V3, corner: true };
    const pl = host.plane(), ab = screenToPlane(P, pl, ...p);
    if (!ab) return null;
    const g = host.grid();
    return { at: planePoint(pl, g ? [Math.round(ab[0] / g) * g, Math.round(ab[1] / g) * g] : ab), corner: false };
  };

  const finish = (closed = false) => {
    const pts = points;
    points = []; hover = null;
    if (pts.length < 2) { host.render(); return; }
    const wires = pts.slice(1).map((q, i) => [pts[i], q] as [V3, V3]);
    if (closed && pts.length > 2) wires.push([pts[pts.length - 1], pts[0]]);
    host.snapshot();
    const doc = host.doc(), line: MeshShape = { id: doc.nextId, kind: "mesh", mesh: { faces: [], corners: [], wires }, offset: [0, 0, 0] };
    host.setDoc({ ...doc, shapes: [...doc.shapes, line], nextId: doc.nextId + 1 });
    host.select(new Set([line.id]));
    host.say(`Line: ${wires.length} piece${wires.length > 1 ? "s" : ""}${closed ? ", closed" : ""}. Draw another, or V to select.`);
    host.render();
  };

  /** A press: a point (the first point again closes the line; a quick second press on the last point ends it). */
  const down = (p: V2, shift: boolean) => {
    const now = performance.now(), { P } = host.cam(), q = pointAt(p, shift);
    if (!q) { host.say("The drawing plane is edge-on here: turn the view."); return; }
    const near = (a: V3) => { const s = P(...a); return Math.hypot(s[0] - p[0], s[1] - p[1]) < SNAP_PX; };
    if (points.length > 2 && near(points[0])) { finish(true); return; }
    if (points.length && near(points[points.length - 1]) && now - lastPress < DOUBLE_MS) { finish(); return; }
    lastPress = now;
    if (points.length && near(points[points.length - 1])) return;            // the same point twice: nothing to join
    points = [...points, q.at];
    if (points.length === 1) host.say("Line: click the next point · Shift: along an axis · click the first point to close · Enter or double-click: done");
    host.render();
  };
  const move = (p: V2, shift: boolean) => { hover = pointAt(p, shift); host.render(); };
  /** Enter / Esc end the line, Backspace takes the last point back; true when the key was the line's. */
  const key = (e: KeyboardEvent): boolean => {
    if (!points.length) return false;
    if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); finish(); return true; }
    if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); points = points.slice(0, -1); host.render(); return true; }
    return false;
  };

  /** The line so far, the piece to the pointer, the points, and a ring where the pointer takes a shape's corner. */
  const draw = (P: Projector, el: El) => {
    if (points.length) {
      const run = [...points, ...(hover ? [hover.at] : [])].map((q) => P(...q).join(" "));
      el("path", { d: "M" + run.join("L"), class: "linedraft" });
      for (const q of points) { const s = P(...q); el("circle", { cx: s[0], cy: s[1], r: 2.5, class: "linept" }); }
    }
    if (hover) { const s = P(...hover.at); el("circle", { cx: s[0], cy: s[1], r: hover.corner ? 6 : 2.5, class: hover.corner ? "linesnap" : "linept" }); }
  };
  /** Leaving the tool: what was drawn so far is kept as a line (two points or more). */
  const leave = () => { if (points.length >= 2) finish(); else { points = []; hover = null; } };
  return { down, move, key, draw, leave, drawing: () => points.length > 0 };
}

/** The point along the world axis (X, Y or Z) from `from` that best follows the pointer on screen. */
function alongAxis(P: Projector, from: V3, p: V2): V3 {
  const o = P(...from), d: V2 = [p[0] - o[0], p[1] - o[1]];
  let best: V3 = from, score = -1;
  for (const a of AXES) {
    const e = P(from[0] + a[0], from[1] + a[1], from[2] + a[2]), u: V2 = [e[0] - o[0], e[1] - o[1]], l2 = u[0] ** 2 + u[1] ** 2;
    if (l2 < 1e-9) continue;
    const t = (d[0] * u[0] + d[1] * u[1]) / l2, fit = Math.abs(d[0] * u[0] + d[1] * u[1]) / Math.sqrt(l2) / (Math.hypot(...d) || 1);
    if (fit > score) { score = fit; best = [from[0] + a[0] * t, from[1] + a[1] * t, from[2] + a[2] * t]; }
  }
  return best;
}
