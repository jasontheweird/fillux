import type { Camera, Projector } from "../src/core/iso";
import type { Plane, V2 } from "../src/model/geom";
import { catmullToBezier, convertAnchor, deleteAnchor, ringToSvg, segmentCount, setHandle, type Anchor, type PathRing } from "./bezier";
import { nearest, splitAt } from "./path-ops";
import { DEFAULT_STROKE, planePoint, screenToPlane, syncProfile, type Doc, type ProfileShape, type Shape } from "./model";
import { setOuter, withPath } from "./path-shape";

/**
 * The 2D vector tools, as in Illustrator:
 *  - Pen (P): click = corner, click-drag = smooth (Alt while dragging breaks the handle), click the first anchor =
 *    close (drag on it to curve the closing line), Enter/Esc = finish an open path (it gets a round stroke). Not drawing: over a selected path's anchor it
 *    deletes it (−), over its segment it adds one (+).
 *    Alt held = the Anchor Point tool for the moment, Cmd held = Direct Selection, also while drawing.
 *  - Curvature (Shift+~): click points, the curve runs smoothly through them; Alt-click = corner point; drag a point
 *    to move it, double-click it to switch corner/smooth; Enter/Esc finishes, click the first point closes.
 *  - Add (+) / Delete (−) / Anchor Point (Shift+C): click a segment / an anchor; Anchor Point drag pulls handles out,
 *    on a handle it moves that side alone, on a segment it bends the segment.
 *  - Direct Selection (A) on path shapes: drag anchors (all selected ones together) and handles (Alt breaks, Shift
 *    snaps to 45°), Shift-click adds anchors to the selection, Delete removes them.
 * Anchors live in each shape's own plane coordinates; a new path is drawn on the current drawing plane.
 */
export type VTool = "pen" | "curvature" | "anchoradd" | "anchordel" | "anchorconvert" | "direct";
export const VECTOR_TOOLS: readonly string[] = ["pen", "curvature", "anchoradd", "anchordel", "anchorconvert"];
export type VectorHost = {
  doc: () => Doc;
  setDoc: (d: Doc) => void;
  snapshot: () => void;
  render: () => void;
  say: (m: string) => void;
  cam: () => { P: Projector; C: Camera };
  plane: () => Plane;
  grid: () => number | null;
  selected: () => ReadonlySet<number>;
  select: (ids: Set<number>) => void;
  pick: (p: V2) => Shape | null;
  fill: () => string;
};
type El = (tag: "path" | "circle" | "rect" | "line", attrs: Record<string, string | number>) => Element;

const HIT_PX = 7, DOUBLE_MS = 350;
const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const snap45 = (v: V2): V2 => { const L = Math.hypot(v[0], v[1]), a = Math.round(Math.atan2(v[1], v[0]) / (Math.PI / 4)) * (Math.PI / 4); return [Math.cos(a) * L, Math.sin(a) * L]; };

type Drag =
  | { kind: "anchor"; id: number; idxs: number[]; start: V2; from: PathRing }
  | { kind: "handle"; id: number; idx: number; side: "in" | "out"; from: PathRing; alone?: boolean }
  | { kind: "bend"; id: number; idx: number; t: number; start: V2; from: PathRing }   // a segment pulled into a curve
  | { kind: "penPull"; i: number; from: Anchor; last: boolean }                       // a point of the path being drawn
  | { kind: "penSide"; i: number; side: "in" | "out" }
  | { kind: "pull"; id: number; idx: number; from: PathRing }
  | { kind: "penHandle" }
  | { kind: "penClose"; first: Anchor }                  // pressed on the first anchor: the path closes on release
  | { kind: "curv"; i: number };

export function vectorTools(host: VectorHost) {
  let pen: { plane: Plane; anchors: Anchor[] } | null = null;
  let curv: { plane: Plane; pts: Array<{ p: V2; corner?: boolean }> } | null = null;
  let drag: Drag | null = null;
  let pointer: V2 | null = null, lastPress = 0;
  let picked = new Set<string>();                         // selected anchors, "id:index"
  let altHeld = false;                                    // Alt with the Pen: every handle of the selected paths shows
  // Cmd/Ctrl+Z while a path is being drawn takes back its last point, as in Illustrator; Shift puts
  // it back. The points taken back wait here until a new point is placed or the path ends.
  let undone: { pen: Anchor[]; curv: Array<{ p: V2; corner?: boolean }> } = { pen: [], curv: [] };

  const P = () => host.cam().P;
  const onPlane = (pl: Plane, p: V2, snapGrid = true): V2 | null => {
    const uv = screenToPlane(P(), pl, p[0], p[1]);
    if (!uv) return null;
    const g = snapGrid ? host.grid() : null;
    return g ? [Math.round(uv[0] / g) * g, Math.round(uv[1] / g) * g] : uv;
  };
  const scr = (pl: Plane, uv: V2): V2 => P()(...planePoint(pl, uv)) as V2;
  const shapeById = (id: number) => host.doc().shapes.find((s) => s.id === id) as ProfileShape | undefined;
  const replace = (s: ProfileShape) => { const d = host.doc(); host.setDoc({ ...d, shapes: d.shapes.map((x) => (x.id === s.id ? s : x)) }); };
  const pathShapes = () => host.doc().shapes.filter((s): s is ProfileShape => s.kind === "profile" && !s.hidden && host.selected().has(s.id) && !!s.path);

  /** The selected path anchor or handle under the pointer. */
  function hitPoint(p: V2, convert = false): { s: ProfileShape; idx: number; side?: "in" | "out" } | null {
    // to convert points, a drawn rectangle or polygon counts as a path too; it becomes one when a point is changed
    const shapes = convert ? host.doc().shapes.flatMap((s) => (s.kind === "profile" && !s.hidden && !s.ball && !s.glyphs && !s.image && host.selected().has(s.id) ? [withPath(s)] : [])) : pathShapes();
    for (const s of shapes) {
      const r = s.path!.outer;
      for (let i = 0; i < r.anchors.length; i++) {
        const a = r.anchors[i];
        if (convert || picked.has(`${s.id}:${i}`)) for (const side of ["in", "out"] as const) {
          const h = a[side];
          if (h && dist(scr(s.plane, add(a.p, h)), p) < HIT_PX) return { s, idx: i, side };
        }
        if (dist(scr(s.plane, a.p), p) < HIT_PX) return { s, idx: i };
      }
    }
    return null;
  }

  /** The selected path segment under the pointer (to add an anchor there). */
  function hitSegment(p: V2): { s: ProfileShape; index: number; t: number } | null {
    for (const s of host.doc().shapes) {
      if (s.kind !== "profile" || s.hidden || !host.selected().has(s.id) || s.ball || s.glyphs || s.image) continue;
      const ps = withPath(s), uv = onPlane(ps.plane, p, false);
      if (!uv) continue;
      const n = nearest(ps.path!.outer, uv);
      if (n && dist(scr(ps.plane, n.point), p) < HIT_PX) return { s: ps, index: n.index, t: n.t };
    }
    return null;
  }

  function newShape(plane: Plane, outer: PathRing): void {
    const d = host.doc(), fill = host.fill();
    const s: ProfileShape = syncProfile({ id: d.nextId, kind: "profile", profile: { outer: [], holes: [] }, plane, thickness: 0, radius: 0,
      path: { outer, holes: [] }, fill, ...(outer.closed ? {} : { stroke: { width: DEFAULT_STROKE, fill } }) });
    host.snapshot();
    host.setDoc({ ...d, shapes: [...d.shapes, s], nextId: d.nextId + 1 });
    host.select(new Set([s.id]));
    host.say(outer.closed ? "Closed path. Thicken it (Cmd + drag) or switch to Iso to make it a solid." : "Open path with a round stroke. Object → Outline Stroke turns it into a shape.");
  }

  /** Two points close only around a curve: two straight lines enclose nothing. */
  const canClose = (as: readonly Anchor[]) => as.length >= 3 || (as.length === 2 && as.some((a) => a.in || a.out));
  /** A closing drag given up: the first anchor as it was before it. */
  function dropClosing() { if (drag?.kind === "penClose" && pen) { pen.anchors[0] = drag.first; drag = null; } }

  function finishPen(closed: boolean) {
    if (!closed) dropClosing();
    const p = pen;
    pen = null; drag = null;
    if (p && (closed ? canClose(p.anchors) : p.anchors.length >= 2)) newShape(p.plane, { anchors: p.anchors, closed });
    host.render();
  }
  function finishCurv(closed: boolean) {
    const c = curv;
    curv = null; drag = null;
    if (c && c.pts.length >= (closed ? 3 : 2)) newShape(c.plane, catmullToBezier(c.pts, closed));
    host.render();
  }

  function editAnchor(tool: VTool, p: V2, alt: boolean): boolean {
    const hit = hitPoint(p, tool === "anchorconvert");
    if ((tool === "anchordel" || tool === "pen") && hit && !hit.side) {
      const r = deleteAnchor(hit.s.path!.outer, hit.idx);
      if (!r) { host.say("A closed path keeps at least 3 anchors."); return true; }
      host.snapshot(); replace(setOuter(hit.s, r)); picked.clear(); host.render(); return true;
    }
    if (tool === "anchorconvert" && hit && !hit.side) {
      host.snapshot(); replace(hit.s);
      picked = new Set([`${hit.s.id}:${hit.idx}`]);                   // its handles stay in view, ready to be dragged
      drag = { kind: "pull", id: hit.s.id, idx: hit.idx, from: hit.s.path!.outer };
      host.render(); return true;
    }
    if (tool === "anchorconvert" && hit?.side) {                     // Shift+C on a handle: break it from its partner
      host.snapshot();
      picked = new Set([`${hit.s.id}:${hit.idx}`]);
      drag = { kind: "handle", id: hit.s.id, idx: hit.idx, side: hit.side, from: hit.s.path!.outer, alone: true };
      host.render(); return true;
    }
    if (tool === "anchorconvert") {                                  // on a segment: pull it into a curve
      const seg = hitSegment(p), start = seg && onPlane(seg.s.plane, p, false);
      if (seg && start) { host.snapshot(); replace(seg.s); drag = { kind: "bend", id: seg.s.id, idx: seg.index, t: Math.min(0.9, Math.max(0.1, seg.t)), start, from: seg.s.path!.outer }; return true; }
    }
    if (tool === "anchoradd" || tool === "pen") {
      const seg = hitSegment(p);
      if (seg) { host.snapshot(); replace(setOuter(seg.s, splitAt(seg.s.path!.outer, seg.index, seg.t))); host.render(); return true; }
    }
    if (tool !== "pen" && !alt) {                                    // + − Shift+C need a selected path: a click selects one
      const s = host.pick(p);
      if (s && s.kind === "profile") { host.select(new Set([s.id])); host.render(); return true; }
    }
    return false;
  }

  function down(tool: VTool, e: PointerEvent, p: V2): boolean {
    pointer = p;
    const now = performance.now(), dbl = now - lastPress < DOUBLE_MS;
    lastPress = now;
    if (tool === "pen" && (e.metaKey || e.ctrlKey)) {                // Cmd: Direct Selection for the moment
      if (pen) { finishPen(false); return true; }                    // Cmd + click ends an open path, as in Illustrator
      return direct(e, p, true);
    }
    if (tool === "pen" && pen && convertDrawn(p, e.altKey)) { host.render(); return true; }
    if (tool === "pen") {
      if (!pen && e.altKey && editAnchor("anchorconvert", p, true)) return true;   // Alt: the Anchor Point tool
      if (!pen && editAnchor(tool, p, e.altKey)) return true;
      const pl = pen?.plane ?? host.plane(), uv = onPlane(pl, p);
      if (!uv) { host.say("This view sees the drawing plane edge-on: switch to 2D (D) or Front."); return true; }
      if (pen && pen.anchors.length >= 2 && dist(scr(pl, pen.anchors[0].p), p) < HIT_PX) {
        drag = { kind: "penClose", first: pen.anchors[0] };            // closes on release, so the last line can be curved by dragging
        host.render(); return true;
      }
      if (!pen) pen = { plane: pl, anchors: [] };
      pen.anchors.push({ p: uv, kind: "corner" });
      undone = { pen: [], curv: [] };
      drag = { kind: "penHandle" };
      host.render(); return true;
    }
    if (tool === "curvature") {
      const pl = curv?.plane ?? host.plane(), uv = onPlane(pl, p);
      if (!uv) { host.say("This view sees the drawing plane edge-on: switch to 2D (D) or Front."); return true; }
      if (curv) {
        const i = curv.pts.findIndex((q) => dist(scr(pl, q.p), p) < HIT_PX);
        if (i === 0 && curv.pts.length >= 3 && !dbl) { finishCurv(true); return true; }
        if (i >= 0) {
          if (dbl) curv.pts[i] = { ...curv.pts[i], corner: !curv.pts[i].corner };
          else drag = { kind: "curv", i };
          host.render(); return true;
        }
      } else curv = { plane: pl, pts: [] };
      curv.pts.push({ p: uv, corner: e.altKey });
      undone = { pen: [], curv: [] };
      host.render(); return true;
    }
    if (tool === "anchoradd" || tool === "anchordel" || tool === "anchorconvert") return editAnchor(tool, p, e.altKey);
    return direct(e, p);
  }

  /**
   * Changing the path being drawn: a press on its last point drops the handle leading on (a drag pulls a new one), and
   * with Alt any other point or handle is converted as the Anchor Point tool does. The first point stays the closing one.
   */
  function convertDrawn(p: V2, alt: boolean): boolean {
    if (!pen) return false;
    const pl = pen.plane, as = pen.anchors, n = as.length - 1;
    if (alt) for (let i = 0; i <= n; i++) for (const side of ["in", "out"] as const) {
      const h = as[i][side];
      if (h && dist(scr(pl, add(as[i].p, h)), p) < HIT_PX) { drag = { kind: "penSide", i, side }; return true; }
    }
    const i = as.findIndex((a, k) => (alt ? k > 0 : k === n) && dist(scr(pl, a.p), p) < HIT_PX);
    if (i < 0) return false;
    const last = i === n && !alt;
    drag = { kind: "penPull", i, from: as[i], last };
    if (last) as[i] = { ...as[i], out: undefined, kind: "corner" };
    return true;
  }

  /** Direct Selection on path shapes: anchors and handles. */
  function direct(e: PointerEvent, p: V2, withPen = false): boolean {
    const hit = hitPoint(p);
    if (hit?.side) { host.snapshot(); drag = { kind: "handle", id: hit.s.id, idx: hit.idx, side: hit.side, from: hit.s.path!.outer }; return true; }
    if (hit) {
      const key = `${hit.s.id}:${hit.idx}`;
      if (e.shiftKey) { if (picked.has(key)) picked.delete(key); else picked.add(key); host.render(); return true; }
      if (!picked.has(key)) picked = new Set([key]);
      const idxs = [...picked].filter((k) => k.startsWith(`${hit.s.id}:`)).map((k) => Number(k.split(":")[1]));
      host.snapshot();
      drag = { kind: "anchor", id: hit.s.id, idxs, start: onPlane(hit.s.plane, p, false) ?? [0, 0], from: hit.s.path!.outer };
      host.render(); return true;
    }
    // the tool itself picks shapes and their sides on release (editor.ts pickWithin)
    const s = withPen ? host.pick(p) : null;
    if (s && s.kind === "profile" && s.path) { host.select(new Set([s.id])); picked.clear(); host.render(); return true; }
    picked.clear();
    return false;                                                    // polygon shapes: the old Direct Selection
  }

  /** Alt pressed or let go with the Pen: the handles that can be grabbed show or hide. */
  function setAlt(tool: VTool, on: boolean) { const now = on && tool === "pen"; if (now !== altHeld) { altHeld = now; host.render(); } }

  function move(tool: VTool, e: PointerEvent, p: V2): boolean {
    pointer = p;
    setAlt(tool, e.altKey);
    if (!drag) { if (pen || curv) { host.render(); return true; } return false; }
    if (drag.kind === "penHandle" && pen) {
      const a = pen.anchors[pen.anchors.length - 1], uv = onPlane(pen.plane, p, false);
      if (!uv || dist(scr(pen.plane, a.p), p) < 3) return true;
      let h = sub(uv, a.p);
      if (e.shiftKey) h = snap45(h);
      pen.anchors[pen.anchors.length - 1] = e.altKey ? { ...a, out: h, kind: "corner" } : { ...a, in: [-h[0], -h[1]], out: h, kind: "symmetric" };
      host.render(); return true;
    }
    if (drag.kind === "penClose" && pen) {
      const a = drag.first, uv = onPlane(pen.plane, p, false);
      if (!uv) return true;
      if (dist(scr(pen.plane, a.p), p) < 3) { pen.anchors[0] = a; host.render(); return true; }
      let h = sub(uv, a.p);
      if (e.shiftKey) h = snap45(h);
      // the closing line takes the handle opposite the pointer, as at every other anchor; a first anchor that was a
      // corner keeps the line already drawn from it as it is, a smooth one turns as a whole (Alt: only the closing side)
      const back: V2 = [-h[0], -h[1]];
      pen.anchors[0] = a.kind === "corner" || e.altKey ? { ...a, in: back, kind: "corner" } : { ...a, in: back, out: h };
      host.render(); return true;
    }
    if ((drag.kind === "penPull" || drag.kind === "penSide") && pen) {
      const d = drag, a = pen.anchors[d.i], uv = onPlane(pen.plane, p, false);
      if (!uv || (d.kind === "penPull" && dist(scr(pen.plane, a.p), p) < 3)) return true;
      let h = sub(uv, a.p);
      if (e.shiftKey) h = snap45(h);
      pen.anchors[d.i] = d.kind === "penSide" ? setHandle(a, d.side, h, true)
        : d.last ? { ...a, out: h, kind: "corner" } : { ...a, in: [-h[0], -h[1]], out: h, kind: "symmetric" };
      host.render(); return true;
    }
    if (drag.kind === "curv" && curv) {
      const uv = onPlane(curv.plane, p);
      if (uv) curv.pts[drag.i] = { ...curv.pts[drag.i], p: uv };
      host.render(); return true;
    }
    const d = drag, s = "id" in d ? shapeById(d.id) : undefined;
    if (!s || !("from" in d) || !("id" in d)) return true;
    const uv = onPlane(s.plane, p, d.kind === "anchor");
    if (!uv) return true;
    let r: PathRing = d.from;
    if (d.kind === "anchor") {
      const delta = sub(uv, d.start);
      r = { ...d.from, anchors: d.from.anchors.map((a, i) => (d.idxs.includes(i) ? { ...a, p: add(a.p, delta) } : a)) };
    } else if (d.kind === "handle") {
      let h = sub(uv, d.from.anchors[d.idx].p);
      if (e.shiftKey) h = snap45(h);
      r = { ...d.from, anchors: d.from.anchors.map((a, i) => (i === d.idx ? setHandle(a, d.side, h, d.alone || e.altKey) : a)) };
    } else if (d.kind === "bend") {
      // both handles of the segment move alike, by what keeps the pressed point under the pointer
      const n = d.from.anchors.length, j = (d.idx + 1) % n, t = d.t, k = 1 / (3 * t * (1 - t)), by = sub(uv, d.start), dv: V2 = [by[0] * k, by[1] * k];
      const a = d.from.anchors[d.idx], b = d.from.anchors[j], third: V2 = [(b.p[0] - a.p[0]) / 3, (b.p[1] - a.p[1]) / 3], straight = !a.out && !b.in;
      const o = a.out ?? (straight ? third : [0, 0]), q = b.in ?? (straight ? [-third[0], -third[1]] as V2 : [0, 0]);
      r = { ...d.from, anchors: d.from.anchors.map((x, i) => (i === d.idx ? { ...x, out: add(o as V2, dv), kind: "corner" as const } : i === j ? { ...x, in: add(q as V2, dv), kind: "corner" as const } : x)) };
    } else if (d.kind === "pull") {
      if (dist(scr(s.plane, d.from.anchors[d.idx].p), p) < 3) return true;       // not yet a drag: a click converts
      let h = sub(uv, d.from.anchors[d.idx].p);
      if (e.shiftKey) h = snap45(h);
      r = { ...d.from, anchors: d.from.anchors.map((a, i) => (i === d.idx ? { ...a, in: [-h[0], -h[1]], out: h, kind: "symmetric" } : a)) };
    }
    replace(setOuter(s, r));
    host.render(); return true;
  }

  function up(tool: VTool): boolean {
    if (!drag) return false;
    const d = drag;
    if (d.kind === "penClose" && pen) {
      if (canClose(pen.anchors)) { finishPen(true); return true; }
      dropClosing(); host.say("Two points with a straight line cannot close: add a point, or drag here to curve the line."); host.render(); return true;
    }
    drag = null;
    if (d.kind === "penPull" && !d.last && pen && pen.anchors[d.i] === d.from) pen.anchors[d.i] = { p: d.from.p, kind: "corner" };   // Alt + click: a corner
    if (d.kind === "pull") {                                         // a click without a drag: Shift+C switches corner/smooth
      const s = shapeById(d.id);
      if (s?.path && JSON.stringify(s.path.outer) === JSON.stringify(d.from)) replace(setOuter(s, convertAnchor(d.from, d.idx)));
    }
    host.render(); return true;
  }

  function key(tool: VTool, e: KeyboardEvent): boolean {
    if (e.key === "Alt") { setAlt(tool, true); return false; }
    if ((pen || curv) && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); stepDrawing(!e.shiftKey); return true; }
    if (pen && (e.key === "Enter" || e.key === "Escape")) { e.preventDefault(); finishPen(false); return true; }
    if (curv && (e.key === "Enter" || e.key === "Escape")) { e.preventDefault(); finishCurv(false); return true; }
    if (pen && e.key === "Backspace") { e.preventDefault(); dropClosing(); pen.anchors.pop(); if (!pen.anchors.length) pen = null; host.render(); return true; }
    if (curv && e.key === "Backspace") { e.preventDefault(); curv.pts.pop(); if (!curv.pts.length) curv = null; host.render(); return true; }
    if ((e.key === "Delete" || e.key === "Backspace") && picked.size && tool === "direct") {
      e.preventDefault();
      host.snapshot();
      const byShape = new Map<number, number[]>();
      for (const k of picked) { const [id, i] = k.split(":").map(Number); byShape.set(id, [...(byShape.get(id) ?? []), i]); }
      for (const [id, idxs] of byShape) {
        const s = shapeById(id);
        if (!s?.path) continue;
        const keep = s.path.outer.anchors.filter((_, i) => !idxs.includes(i));
        if (keep.length >= (s.path.outer.closed ? 3 : 2)) replace(setOuter(s, { ...s.path.outer, anchors: keep }));
        else { const doc = host.doc(); host.setDoc({ ...doc, shapes: doc.shapes.filter((x) => x.id !== id) }); }
      }
      picked.clear(); host.render(); return true;
    }
    return false;
  }

  /** Anchors (squares; picked = filled), handles (lines + dots) and what is being drawn. */
  function draw(tool: VTool, el: El) {
    for (const s of pathShapes()) {
      const r = s.path!.outer;
      el("path", { d: ringToSvg(r, (uv) => scr(s.plane, uv)), class: "vec-outline" });
      r.anchors.forEach((a, i) => {
        const at = scr(s.plane, a.p), on = picked.has(`${s.id}:${i}`);
        if (on || altHeld) for (const side of ["in", "out"] as const) {
          const h = a[side];
          if (!h) continue;
          const q = scr(s.plane, add(a.p, h));
          el("line", { x1: at[0], y1: at[1], x2: q[0], y2: q[1], class: "vec-handle" });
          el("circle", { cx: q[0], cy: q[1], r: 3, class: "vec-handle-dot" });
        }
        el("rect", { x: at[0] - 3.5, y: at[1] - 3.5, width: 7, height: 7, class: "vec-anchor" + (on ? " on" : "") });
      });
    }
    const live = pen ? { plane: pen.plane, ring: { anchors: pen.anchors, closed: drag?.kind === "penClose" } as PathRing }
      : curv ? { plane: curv.plane, ring: catmullToBezier(curv.pts, false) } : null;
    if (!live) return;
    const pts = live.ring.anchors;
    // what the next click would add: the rubber band from the last anchor (or the curve through the pointer)
    const first = pen && pointer && pts.length >= 2 && dist(scr(live.plane, pts[0].p), pointer) < HIT_PX;   // over the first anchor: the line that would close it
    if (pointer && !drag && pts.length) {
      const uv = onPlane(live.plane, pointer);
      if (uv) {
        const preview: PathRing = curv ? catmullToBezier([...curv.pts, { p: uv }], false) : { anchors: [pts[pts.length - 1], first ? pts[0] : { p: uv, kind: "corner" }], closed: false };
        el("path", { d: ringToSvg(preview, (q) => scr(live.plane, q)), class: "vec-rubber" });
      }
    }
    if (segmentCount(live.ring) > 0) el("path", { d: ringToSvg(live.ring, (q) => scr(live.plane, q)), class: "vec-live" });
    pts.forEach((a, i) => {
      const at = scr(live.plane, a.p);
      for (const side of ["in", "out"] as const) if (a[side]) {
        const q = scr(live.plane, add(a.p, a[side]!));
        el("line", { x1: at[0], y1: at[1], x2: q[0], y2: q[1], class: "vec-handle" });
        el("circle", { cx: q[0], cy: q[1], r: 3, class: "vec-handle-dot" });
      }
      el("rect", { x: at[0] - 3.5, y: at[1] - 3.5, width: 7, height: 7, class: "vec-anchor" + (i === 0 ? " first" : "") });
    });
  }

  /** Undo (back) or redo one point of the path being drawn; taking back the only point drops the path. */
  function stepDrawing(back: boolean) {
    if (drag?.kind === "penClose") { dropClosing(); host.render(); return; }   // in the middle of closing: only that is taken back
    if (pen) {
      if (back) { const a = pen.anchors.pop(); if (a) undone = { ...undone, pen: [...undone.pen, a] }; if (!pen.anchors.length) pen = null; }
      else if (undone.pen.length) { pen.anchors.push(undone.pen[undone.pen.length - 1]); undone = { ...undone, pen: undone.pen.slice(0, -1) }; }
    } else if (curv) {
      if (back) { const q = curv.pts.pop(); if (q) undone = { ...undone, curv: [...undone.curv, q] }; if (!curv.pts.length) curv = null; }
      else if (undone.curv.length) { curv.pts.push(undone.curv[undone.curv.length - 1]); undone = { ...undone, curv: undone.curv.slice(0, -1) }; }
    }
    host.render();
  }

  /** Leaving the tool: a path being drawn is finished as it is (open). */
  function leave() { if (pen) finishPen(false); if (curv) finishCurv(false); drag = null; pointer = null; altHeld = false; }
  const busy = () => !!(pen || curv || drag);
  const clearPicked = () => { picked.clear(); };
  const altUp = () => setAlt("pen", false);
  return { down, move, up, key, altUp, draw, leave, busy, clearPicked };
}
