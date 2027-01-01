import { outlinePlane } from "./taper";
import { type Plane, type V2 } from "../src/model/geom";
import type { Projector } from "../src/core/iso";
import { movePoints, pointKey, pointsOf, removePoints, roundPoints } from "./direct";
import { isLine, planePoint, screenToPlane, type Doc, type MeshShape, type ProfileShape, type Shape } from "./model";
import { withRadii, type MeshCorner } from "./mesh-corners";
import type { Corner } from "./screen-handles";

/**
 * The Direct Selection tool (A), Illustrator's white arrow: it picks points, not shapes. Click a
 * point (Shift adds), or drag a box over several, across shapes; drag any picked point and they all move the same
 * way, by moving edges parallel so the shape never skews (direct.ts); the small round widgets beside picked corners round all of them together. Delete removes the picked points.
 * A click on no point picks the shape under it, alone out of its group, and the side clicked (editor.ts).
 * A solid from a 3D merge or cut shows its upright corners too (mesh-corners.ts): they can be picked and rounded, not moved.
 */
export type DirectHost = {
  doc: () => Doc;
  setShapes: (shapes: Shape[]) => void;               // without an undo step (the drag made one when it began)
  snapshot: () => void;
  render: () => void;
  select: (ids: Set<number>) => void;                 // the shapes owning picked points become the selection
  corners: (s: ProfileShape, P: Projector) => Corner[];
  meshCorners: (s: MeshShape, P: Projector) => MeshCorner[];
  el: (tag: "rect" | "circle" | "path", attrs: Record<string, string | number>) => void;
  snap: (e: PointerEvent) => boolean;
  grid: number;
};
type Drag =
  | { kind: "points"; start: V2; from: Map<number, ProfileShape> }
  | { kind: "round"; id: number; corner: Corner; top?: Plane }
  | { kind: "box"; start: V2; base: Set<string>; moved: boolean };

const CLICK_PX = 4;
const MAX_POINTS = 16;                                  // a curve (an ellipse's 72 points) is not edited point by point
// a text has no points; a shape with curves has its own anchors and handles (vector-tools.ts)
const editableShape = (s: Shape): s is ProfileShape => s.kind === "profile" && !s.hidden && !s.locked && !s.glyphs && !s.path && !s.image && s.profile.outer.length <= MAX_POINTS;
const topOf = outlinePlane;                                                     // the base once the top is tapered
const solidOf = (s: Shape): s is MeshShape => s.kind === "mesh" && !s.hidden && !s.locked && !isLine(s);
/** A solid's corner as a picked point: its id, then @ and the corner's key (a shape's points are id:index). */
const meshKey = (id: number, key: string) => `${id}@${key}`;
const meshKeysOf = (keys: ReadonlySet<string>, id: number) => [...keys].filter((k) => k.startsWith(id + "@")).map((k) => k.slice(k.indexOf("@") + 1));

export function directTool(host: DirectHost) {
  let points = new Set<string>(), drag: Drag | null = null, box = "";
  const shapes = () => host.doc().shapes.filter(editableShape);
  const pointsOnScreen = (P: Projector) => shapes().flatMap((s) => s.profile.outer.map((q, i) => ({ s, i, key: pointKey(s.id, i), at: P(...planePoint(topOf(s), q)) as V2 })));
  const solids = () => host.doc().shapes.filter(solidOf);
  const solidPoints = (P: Projector) => solids().flatMap((s) => host.meshCorners(s, P).map((c) => ({ s, c, key: meshKey(s.id, c.key), at: c.at })));
  const widgets = (P: Projector): Array<{ s: Shape; c: Corner; top?: Plane }> => [
    ...shapes().flatMap((s) => { const on = new Set(pointsOf(points, s.id)); return host.corners(s, P).filter((c) => on.has(c.index) && !Number.isNaN(c.widget[0])).map((c) => ({ s, c })); }),
    ...solidPoints(P).filter((q) => points.has(q.key) && !Number.isNaN(q.c.widget[0])).map((q) => ({ s: q.s as Shape, c: q.c as Corner, top: q.c.top })),
  ];
  const choose = (next: Set<string>) => { points = next; host.select(new Set([...points].map((k) => Number.parseInt(k, 10)))); };

  return {
    get points() { return points; },
    clear() { points = new Set(); drag = null; box = ""; },
    render(P: Projector) {
      for (const p of [...pointsOnScreen(P), ...solidPoints(P)]) host.el("rect", { x: p.at[0] - 3, y: p.at[1] - 3, width: 6, height: 6, class: "pt" + (points.has(p.key) ? " on" : "") });
      for (const { c } of widgets(P)) host.el("circle", { cx: c.widget[0], cy: c.widget[1], r: 3.5, class: "handle" });
      if (box) host.el("path", { d: box, class: "preview" });
    },
    down(e: PointerEvent, p: V2, P: Projector) {
      const w = widgets(P).find(({ c }) => Math.hypot(c.widget[0] - p[0], c.widget[1] - p[1]) < 6);
      if (w) { host.snapshot(); drag = { kind: "round", id: w.s.id, corner: w.c, top: w.top }; return; }
      // a solid's corner: picked (Shift adds or takes away), never moved
      const sp = solidPoints(P).find((q) => Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 6);
      if (sp) { const next = e.shiftKey ? new Set(points) : new Set<string>(); if (e.shiftKey && next.has(sp.key)) next.delete(sp.key); else next.add(sp.key); choose(next); host.render(); return; }
      const hit = pointsOnScreen(P).find((q) => Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 6);
      if (hit) {
        if (e.shiftKey) { const next = new Set(points); if (next.has(hit.key)) next.delete(hit.key); else next.add(hit.key); choose(next); host.render(); return; }
        if (!points.has(hit.key)) choose(new Set([hit.key]));
        host.snapshot();
        drag = { kind: "points", start: p, from: new Map(shapes().filter((s) => pointsOf(points, s.id).length).map((s) => [s.id, s])) };
        host.render(); return;
      }
      drag = { kind: "box", start: p, base: e.shiftKey ? new Set(points) : new Set(), moved: false };
      if (!e.shiftKey) choose(new Set());
      host.render();
    },
    move(e: PointerEvent, p: V2, P: Projector) {
      if (!drag) return;
      if (drag.kind === "box") {
        if (!drag.moved && Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) < CLICK_PX) return;
        drag.moved = true;
        const [x0, x1] = [Math.min(drag.start[0], p[0]), Math.max(drag.start[0], p[0])], [y0, y1] = [Math.min(drag.start[1], p[1]), Math.max(drag.start[1], p[1])];
        choose(new Set([...drag.base, ...[...pointsOnScreen(P), ...solidPoints(P)].filter((q) => q.at[0] >= x0 && q.at[0] <= x1 && q.at[1] >= y0 && q.at[1] <= y1).map((q) => q.key)]));
        box = `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
      } else if (drag.kind === "points") {
        // every picked point moves by the drag as seen on its own shape's plane
        const d = drag, g = host.grid;
        host.setShapes(host.doc().shapes.map((s) => {
          const from = d.from.get(s.id);
          if (!from) return s;
          const top = topOf(from), a = screenToPlane(P, top, ...d.start), b = screenToPlane(P, top, ...p);
          if (!a || !b) return s;                                              // its plane is seen edge-on: it cannot follow
          const dv: V2 = [b[0] - a[0], b[1] - a[1]];
          return { ...from, profile: { ...from.profile, outer: movePoints(from.profile.outer, pointsOf(points, s.id), dv, host.snap(e) ? g : 0) } };
        }));
      } else {
        // the dragged widget sets the radius (as in the Selection tool); every picked corner takes it
        const d = drag, s = host.doc().shapes.find((q) => q.id === d.id), c = d.corner;
        const top = d.top ?? (s && s.kind === "profile" ? topOf(s) : null), b = top && screenToPlane(P, top, ...p);
        if (!b) return;
        const r = Math.max(0, ((b[0] - c.corner[0]) * c.dir[0] + (b[1] - c.corner[1]) * c.dir[1] - c.gap) * c.sinHalf);
        host.setShapes(host.doc().shapes.map((q) => {
          if (editableShape(q) && pointsOf(points, q.id).length) return roundPoints(q, pointsOf(points, q.id), r);
          const ks = solidOf(q) ? meshKeysOf(points, q.id) : [];
          return ks.length && q.kind === "mesh" ? withRadii(q, ks, r) : q;
        }));
      }
      host.render();
    },
    /** The release; true when it was a plain click on no point. */
    up(): boolean {
      const click = drag?.kind === "box" && !drag.moved;
      drag = null; box = ""; host.render();
      return click;
    },
    /** Delete / Backspace: the picked points go (a shape left with fewer than three goes too). */
    remove(): boolean {
      if (!points.size) return false;
      host.snapshot();
      host.setShapes(host.doc().shapes.flatMap((s) => {
        const idx = s.kind === "profile" ? pointsOf(points, s.id) : [];
        if (!idx.length || s.kind !== "profile") return [s];
        const left = removePoints(s, idx);
        return left ? [left] : [];
      }));
      choose(new Set()); host.render();
      return true;
    },
  };
}
