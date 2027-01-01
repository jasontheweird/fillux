import { drawMeshes } from "../src/model/hlr";
import { drawFilled, type ClipNode, type FillFace, pieceKeys } from "../src/model/fill";
import { gradientDef, type Gradient } from "../src/scene/gradient";
import { lookOf } from "./filled-svg";
import { add, dot, meshPoints, sub, type Plane, type V2, type V3 } from "../src/model/geom";
import { baseMeshOf, PX_PER_UNIT, cuttable, syncProfile, isLine, outlineOf, BOARD_STEPS, GRID, camera, cameraAt, drawingPlane, meshOf, planePoint, screenToPlane, translate, VIEWS, type Doc, type Group, type MeshShape, type ProfileShape, type Shape, type ViewName } from "./model";
import { booleansAuto, type BoolOp } from "./booleans";
import { exportsFor, sceneOf } from "./exports";
import { edgeShift, moveEdge } from "./edge-move";
import { splitDrag } from "./drag-split";
import { boundsOf, snapMove, snapPoint, unionOf, type Bounds, type Guide } from "./align";
import { alignPanel } from "./align-panel";
import { dock } from "./dock";
import { layersPanel } from "./layers-panel";
import { arrangeShapes, type Arrange } from "./layers";
import { asProfiles } from "./prism";
import { copiesOf, defaultRepeat, MAX_COPIES, repeatHandles, respace, stagesOf, withStages, type Repeat, type RepeatMode } from "./repeat";
import { expandRepeat } from "./repeat-expand";
import { repeatPanel } from "./repeat-panel";
import { addCopies, chainOf, clickSet, groupSelection, pruneGroups, selectedGroup, ungroupSelection } from "./groups";
import { directTool } from "./direct-tool";
import { turned, viewGizmo, type Facing } from "./view-gizmo";
import { attach, facePlane, faceOn, layOnFace, LIFT, readingOf } from "./isolate";
import { decalAway, facingOf, placeDecals } from "./decals";
import { cameraMode } from "./camera-view";
import { frameOf } from "../src/scene/rig";
import { rotateUi } from "./rotate-ui";
import { lineTool } from "./line-tool";
import { meshCornerHandles, meshFaceAt, meshRoundTo, roundFace } from "./mesh-corners";
import type { Drag } from "./drag-types";
import { shortcutSheet } from "./shortcuts";
import { penFlyout } from "./pen-flyout";
import { svgDrop, withIcon } from "./svg-drop";
import { openDocs } from "./doc-open";
import { paintAttrs, strokePanel } from "./stroke-panel";
import { fillPanel } from "./fill-panel";
import { VECTOR_TOOLS, vectorTools, type VTool } from "./vector-tools";
import { history } from "./history";
import { faceAt, pushFrom, type FaceHit } from "./box-face";
import { samePiece, surfaceAt, surfaceOf } from "./face-pick";
import { ballHeight } from "./ball";
import { resizeBox, scalePath, scaleProfile } from "./box-scale";
import { pushSide } from "./push-pull";
import { aimTaper, bakeTaper, outlinePlane, tapered, taperScale, taperStart } from "./taper";
import { typeTool } from "./type-tool";
import { boxOnScreen, dragHandle, isText, seenPx, textHandles } from "./text-box";
import { contextMenu } from "./context-menu";
import { gradientBar } from "./gradient-bar";
import { patternUse } from "./pattern-frames";
import { sprayLayers } from "../src/scene/spray";
import { outlineStroke } from "./path-shape";
import { clipsRound, clipTree, lidOf, makeClip, maskIds, releaseClip } from "./clips";
import { carry, ridersOn, ridersUp, type Rider } from "./riders";
import { imageUrl, isImage, placesOf, readImage, type ImageInfo } from "./image-store";
import { cornerTurnAt, turnedTo } from "./corner-turn";
import { scissorsTool } from "./scissors";
import { depthOrder, screenOverlap } from "../src/model/depth-order";
import { bboxOnScreen, cornerHandles, sideHandles, towardView } from "./screen-handles";
import { cellAt, EDGE_PICK_PX, inRing, nearRing, ringsOf, touchesBox } from "./picking";
import { onScreen, raised, reachIn, ringFor, scale3 } from "./drag-helpers";
import { builderApply, builderApply3d, makeBuilder, type Builder, type Builder3 } from "./shape-builder";

/**
 * The editor. Draw flat shapes on the plane of the current view, merge or cut them (2D and 3D), pull a
 * thickness with Cmd + drag, round corners from the corner handles, move in 3D, Shift to snap, Alt (Option) + drag
 * to duplicate. Every solid is drawn by the same hidden-line renderer as the library (rules A–E).
 */
type Tool = "select" | "direct" | "rect" | "ellipse" | "ball" | "line" | "builder" | "pen" | "curvature" | "anchoradd" | "anchordel" | "anchorconvert" | "taper" | "type" | "scissors";
const isVec = (t: Tool): boolean => VECTOR_TOOLS.includes(t);
const NS = "http://www.w3.org/2000/svg";

const svg = document.getElementById("view") as unknown as SVGSVGElement;
// messages only (errors, "copied"): shown briefly, then hidden; no permanent status bar
const status = document.getElementById("status")!;
let statusTimer = 0;
new MutationObserver(() => {
  if (!status.textContent) return;
  status.classList.add("on"); clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => { status.classList.remove("on"); }, 2500);
}).observe(status, { childList: true, characterData: true, subtree: true });
let doc: Doc = { shapes: [], nextId: 1 };
let selected = new Set<number>();
let tool: Tool = "select", view: ViewName = "iso", zoom = 1.6, pan: V2 = [0, 0];
/** How the drawing is filled on screen now. */
const lookNow = () => lookOf(doc);

function restore(s: string) { doc = JSON.parse(s); selected = new Set([...selected].filter((id) => doc.shapes.some((x) => x.id === id))); forget(); render(); }
/** After the document is replaced or undone: no side picked, no press half done, no text being typed. */
function forget() { faceSel = null; faceHover = null; cancelPress(); typer?.reset(); }
function cancelPress() { typer?.cancel(); scissors.cancel(); gradBar.cancel(); }
const { snapshot, settle, step: undoStep } = history(() => JSON.stringify(doc), (s) => restore(s));

function size(): [number, number] { const r = svg.getBoundingClientRect(); return [r.width, r.height]; }
/** The view turned freely with the view cube (null: one of the named views). Drawing then goes on the floor. */
let orbit: Facing | null = null;
/**
 * Isolation mode (isolate.ts): drawing on one flat face of an object, seen straight on. `own`: the shapes already
 * drawn on that face (kept from earlier); every shape made since `startId` is drawn there too. `prev`: the view to go
 * back to.
 */
type Isolation = { id: number; plane: Plane; facing: Facing; startId: number; own: Set<number>; prev: { view: ViewName; orbit: Facing | null; zoom: number; pan: V2 } };
let iso: Isolation | null = null;
const isoOwn = (s: Shape) => !!iso && (s.id >= iso.startId || iso.own.has(s.id));
function cam() {
  const [w, h] = size(), at: V2 = [w / 2 + pan[0], h / 2 + pan[1]];
  if (iso && !camView.isOn()) return cameraAt(iso.facing.az, iso.facing.k, zoom, at);   // Tab still shows the camera's view
  return orbit ? cameraAt(orbit.az, orbit.k, zoom, at) : camera(view, zoom, at);
}
/** The way the camera looks now (no zoom or pan): what exports follow, so the object goes out as it is seen. */
const facingNow = (): Facing => (iso && !camView.isOn() ? iso.facing : orbit ?? { az: VIEWS[view].az, k: VIEWS[view].k });
/** The plane new shapes go on: the isolated face, or the view's drawing plane. */
const activePlane = (): Plane => iso?.plane ?? drawingPlane(view);
function pointer(e: PointerEvent | MouseEvent): V2 { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element) => {
  const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, String(attrs[k])); parent.appendChild(n); return n;
};

/* ---------- drawing ---------- */
/** Per shape: its fill on screen (for picking), its depth, and for a flat shape seen edge-on (no fill) the line it draws. */
let fills: Array<{ id: number; d: string; depth: number; edge?: string }> = [];
let fillUi: { sync: () => void; fill?: () => string; toggleTarget?: () => void; eyedropper?: () => void; swap?: () => void; gradientStop?: () => number | null; setGradient?: (g: Gradient, undoable: boolean, stop?: number) => void } | null = null;   // the Fill box (fill-panel.ts), wired below
/** The faces as last drawn, shape by shape: where a gradient runs (its bar, gradient-bar.ts). */
let faceFillsDrawn = new Map<number, FillFace[]>();
const gradBar = gradientBar({
  get() {
    const s = soleShape(), stop = fillUi?.gradientStop?.() ?? null;
    if (!s || stop === null || (tool !== "select" && tool !== "direct")) return null;
    const side = pickedSide(), own = new Set((s.faceFills ?? []).map((f) => f.gradient));
    const mine = side && s.faceFills?.find((f) => side.same(f)), g = mine ? mine.gradient : s.gradient;   // a side with nothing of its own: the object's
    const box = g && faceFillsDrawn.get(s.id)?.find((f) => f.gradient && (mine ? f.gradient === g : !own.has(f.gradient)))?.gradientBox;
    return g && box ? { g, box, picked: stop } : null;
  },
  set: (g, first, stop) => fillUi?.setGradient?.(g, first, stop),
  render: () => render(), say: (m) => { status.textContent = m; },
});
/** The canvas's gradient fills (gradient.ts), made again on every render: canvasGradient gives each one its id. */
let gradDefs: Element | null = null, gradCount = 0;
function canvasGradient(g: Gradient, box?: [number, number, number, number]): string {
  const id = `cg-${++gradCount}`;
  gradDefs?.insertAdjacentHTML("beforeend", gradientDef(id, g, box));
  return id;
}
/** The canvas's picture elements, kept from one render to the next: the browser reads each picture once, so it never flickers. */
const pictures = new Map<string, SVGImageElement>();
function drawImage(key: string, image: ImageInfo, at: { d: string; m: readonly number[] }, into: SVGElement) {
  const url = imageUrl(image.id), id = `pic-${key}`;
  if (!url) { el("path", { d: at.d, class: "face-fill nopic" }, into); return; }
  el("path", { d: at.d }, el("clipPath", { id }, gradDefs!));
  const k = `${key} ${image.id}`, pic = pictures.get(k) ?? (el("image", { href: url, width: 1, height: 1, preserveAspectRatio: "none" }, into) as SVGImageElement);
  pictures.set(k, pic);
  pic.setAttribute("transform", `matrix(${at.m.join(" ")})`);
  el("g", { "clip-path": `url(#${id})` }, into).append(pic);
}
function render() {
  if (iso && !doc.shapes.some((s) => s.id === iso!.id)) leaveIso(false);   // undone past the object: nothing to draw on
  fillUi?.sync();
  const { C, P } = cam();
  tidySolids();
  if (keyId !== null && (!selected.has(keyId) || selected.size < 2)) keyId = null;   // the key object only lives in a selection of two or more
  svg.replaceChildren();
  gradDefs = el("defs", {}, svg); gradCount = 0;
  // the grid of the drawing plane: dim, so it never reads as part of the figure
  const g = el("g", { class: "grid" + (gridOn && !camView.isOn() ? "" : " off") }, svg), pl = activePlane(), N = BOARD_STEPS;
  for (let i = -N; i <= N; i++) {
    for (const [a0, b0, a1, b1] of [[i * GRID, -N * GRID, i * GRID, N * GRID], [-N * GRID, i * GRID, N * GRID, i * GRID]]) {
      const p = P(...planePoint(pl, [a0, b0])), q = P(...planePoint(pl, [a1, b1]));
      el("line", { x1: p[0], y1: p[1], x2: q[0], y2: q[1], class: i === 0 ? "axis" : "" }, g);
    }
  }
  // a drawing on a face turned away is not seen (decals.ts)
  const hosts = new Set(doc.shapes.filter((s) => !s.hidden).map((s) => s.id));
  const shapes = doc.shapes.filter((s) => !s.hidden && !decalAway({ id: s.id, on: s.on, facing: s.kind === "profile" ? facingOf(s) : undefined }, towardView(C), hosts)), meshes = shapes.map(meshOf);
  const drawn = drawMeshes(P, C, meshes, undefined, { stack: true });   // layer order decides between coplanar shapes
  const view3 = towardView(C);
  // a flat shape seen edge-on (a floor shape from the Front or Side) has no face toward the viewer: the hidden-line pass
  // draws nothing and there is no fill to click, so it is drawn, and picked, as the line it is (every copy of a repeat)
  // a line (the Line tool) is picked near any of its pieces, each its own two-point path
  const edgeOn = (s: Shape, i: number) => isLine(s) ? (meshes[i].wires ?? []).map(([a, b]) => `M${P(...a).join(" ")}L${P(...b).join(" ")}`).join("")
    : s.kind === "profile" && s.thickness <= 0.01 && !drawn[i].fill
    ? meshes[i].faces.map((f) => "M" + f.outer.map((q) => P(...q).join(" ")).join("L") + "Z").join("") : undefined;
  // fills far to near, so a nearer solid's fill covers what is behind it; lines are already hidden-line clean
  // in the order the export paints them (depth-order.ts: on one plane, the layers decide); a drawing right after its object
  const order = placeDecals(depthOrder(meshes, view3, undefined, screenOverlap(meshes, P)), shapes), rank = new Map(order.map((i, k) => [i, k]));
  fills = shapes.map((s, i) => ({ id: s.id, d: drawn[i].fill, depth: rank.get(i)!, edge: edgeOn(s, i) }));   // picked as painted: the last one on top
  const layer = el("g", { class: "figure" }, svg);
  // fills (src/model/fill.ts): flat tones per face, the sweep and the offset shadow
  const look = lookNow(), fd = drawFilled(P, C, meshes, order, shapes.map((s) => s.fill ?? ""), look, shapes.map((s) => s.faceFills), shapes.map((s) => s.gradient), shapes.map(patternUse));
  faceFillsDrawn = new Map(fd.parts.map((p) => [shapes[p.index].id, p.faces]));
  if (fd.shadow) el("path", { d: fd.shadow.d, fill: fd.shadow.fill, class: "face-fill" }, layer);
  const drawPart = (part: typeof fd.parts[number], layer: SVGElement) => {
    const s = shapes[part.index], dim = iso && s.id !== iso.id && !isoOwn(s);
    const gr = el("g", { class: "shape" + (selected.has(s.id) ? " sel" : "") + (s.ghost ? " ghost" : "") + (dim ? " iso-dim" : "") }, layer);
    if (part.sweep) el("path", { d: part.sweep.d, fill: part.sweep.fill, stroke: part.sweep.fill, class: "face-fill" }, gr);
    if (isImage(s) && part.faces.length) { placesOf(s, P).forEach((at, i) => drawImage(`${s.id}.${i}`, s.image, at, gr)); }
    const line = outlineOf(s);                                                 // its outline: around every side seen, as it goes to Figma
    for (const f of part.faces) {
      // a gradient fill: its <linearGradient> goes in the canvas's defs, the face points at it (stroke too, so no seam)
      const paint = f.gradient ? `url(#${canvasGradient(f.gradient, f.gradientBox)})` : f.fill;
      if (!isImage(s)) el("path", { d: f.d, fill: paint, stroke: paint, class: "face-fill" }, gr);
      // a spray: its layers over the gradient (which the eyedropper reads), clipped to the face here, cut to it in a file
      if (f.spray && f.gradient && f.gradientBox && !isImage(s)) {
        const id = `spray-${++gradCount}`, over = el("g", { "clip-path": `url(#${id})`, class: "face-marks" }, gr);
        el("path", { d: f.d, "clip-rule": "evenodd" }, el("clipPath", { id }, gradDefs!));
        for (const q of sprayLayers(f.gradient, f.gradientBox, f.spray.region, f.spray.size, false)) el("path", { d: q.d, fill: q.color }, over);
      }
      if (!isImage(s)) for (const q of f.pattern?.marks ?? []) el("path", { d: q.d, fill: q.color, "fill-rule": "evenodd", class: "face-marks" }, gr);   // clicks go to the face under them
      if (line) el("path", { d: f.d, fill: "none", stroke: line.fill, "stroke-width": Math.max(0.5, line.width * zoom), "stroke-linejoin": "round", class: "face-outline" }, gr);
    }
  };
  // clip groups (clips.ts): what is in one is drawn inside its masks, which are not drawn themselves
  const byPart = new Map(fd.parts.map((p) => [p.index, p]));
  maskLids = new Map();
  const lid = (g: Group) => { const l = lidOf(doc, g, P, towardView(C)); if (l) maskLids.set(g.clip!, l.d); return l; };
  const drawNode = (n: ClipNode, into: SVGElement) => {
    if ("part" in n) { const p = byPart.get(n.part); if (p) drawPart(p, into); return; }
    const id = `clip-${n.group}`, cp = el("clipPath", { id }, gradDefs!);
    if (n.lid !== undefined) { for (const part of n.masks) drawNode({ part }, into); el("path", { d: n.lid, "clip-rule": "evenodd" }, cp); }   // a solid mask: its artwork on one lid
    else for (const f of n.masks.flatMap((i) => byPart.get(i)?.faces ?? [])) el("path", { d: f.d, "clip-rule": "evenodd" }, cp);
    const g = el("g", { "clip-path": `url(#${id})` }, into);
    for (const k of n.kids) drawNode(k, g);
  };
  for (const n of clipTree(doc, fd.parts.map((p) => p.index), (i) => shapes[i], lid)) drawNode(n, layer);
  // lines only where editing needs them: the selection, Line-tool lines and flat shapes seen edge-on (never exported)
  for (const i of order) {
    const s = shapes[i];
    if (isText(s) ? !fills[i].edge : !selected.has(s.id) && !isLine(s) && !fills[i].edge) continue;   // a text is its box, never its letters' outlines
    const d = drawn[i].lines || fills[i].edge || "";
    el("path", { d, class: "line" + (s.ghost ? " dash" : "") + (selected.has(s.id) ? " sel" : "") + (s.id === keyId ? " key" : ""), ...paintAttrs(svg, s.paint, `ep-${s.id}`) }, layer);
  }
  // the selected shapes' corners, as in Illustrator: a square anchor on each corner (drag: move the point), and a
  // small round widget just inside it (drag: round the corners)
  if (tool === "builder") drawRegions(P, C);
  else if (tool === "direct") direct.render(P);
  else if (tool !== "taper" && tool !== "scissors") for (const s of shapes) if (selected.has(s.id) && s.kind === "profile" && !s.glyphs) {   // a text: no corner handles
    const corners = cornerHandles(s, P);
    for (const h of corners) {
      el("rect", { x: h.at[0] - 3, y: h.at[1] - 3, width: 6, height: 6, class: "anchor" }, svg);
      if (!Number.isNaN(h.widget[0])) el("circle", { cx: h.widget[0], cy: h.widget[1], r: 3.5, class: "handle" }, svg);
    }
    if (!corners.length) {                                                     // a curve (ellipse): Illustrator's bounding box instead
      const bb = bboxOnScreen(s, P);
      el("path", { d: bb.outline.map((l) => "M" + l.pts.map((q) => q.join(" ")).join("L") + (l.closed ? "Z" : "")).join(""), class: "bbox" }, svg);
      for (const h of bb.handles) el("rect", { x: h.at[0] - 3, y: h.at[1] - 3, width: 6, height: 6, class: "anchor" }, svg);
    }
  }
  // a selected text: its box, with handles for V (text-box.ts)
  for (const s of shapes) if (selected.has(s.id) && isText(s) && (tool === "select" || tool === "direct")) {
    el("path", { d: "M" + boxOnScreen(s, P).map((q) => q.join(" ")).join("L") + "Z", class: "bbox" }, svg);
    if (tool === "select") for (const h of textHandles(s, P)) el("rect", { x: h.at[0] - 3, y: h.at[1] - 3, width: 6, height: 6, class: "anchor" }, svg);
  }
  if (tool === "type") typer?.draw((tag, attrs) => el(tag, attrs, svg));
  // the face of the selected box under the pointer: lit, a click rounds that face's corners
  if (faceHover && (tool === "select" || tool === "direct")) el("path", { d: polysPath(faceHover.polys), "fill-rule": "evenodd", class: "facehl" }, svg);
  const picked = tool === "select" || tool === "direct" ? faceSelPoly(P, C) : null;                // the face picked for its own colour
  if (picked?.length) el("path", { d: polysPath(picked), class: "facesel" }, svg);
  // a merged or cut solid: a square in the middle of each flat side facing the viewer (drag: push or pull that side)
  if (tool !== "builder" && tool !== "direct") for (const s of shapes) if (selected.has(s.id) && s.kind === "mesh") {
    for (const h of sideHandles(s, P, C)) el("rect", { x: h.at[0] - 3.5, y: h.at[1] - 3.5, width: 7, height: 7, class: "anchor side" }, svg);
    for (const h of meshCornerHandles(s, P)) if (!Number.isNaN(h.widget[0])) el("circle", { cx: h.widget[0], cy: h.widget[1], r: 3.5, class: "handle" }, svg);
  }
  if (tool === "select") rotator.draw(P, (tag, attrs) => el(tag, attrs, svg));   // the rotate rings round the selection
  gradBar.draw((tag, attrs) => el(tag, attrs, svg));
  if (tool === "line") lines.draw(P, (tag, attrs) => el(tag, attrs, svg));
  if (tool === "scissors") scissors.draw((tag, attrs) => el(tag, attrs, svg));
  if (isVec(tool) || tool === "direct") vec.draw(tool as VTool, (tag, attrs) => el(tag, attrs, svg));   // anchors, handles, the path being drawn
  // a repeated shape: a diamond past the last copy of each repeat (or on its circle); drag it to space those copies
  for (const rh of repeatHandlesOnScreen(P)) el("path", { d: `M${rh.at[0]} ${rh.at[1] - 5}L${rh.at[0] + 5} ${rh.at[1]}L${rh.at[0]} ${rh.at[1] + 5}L${rh.at[0] - 5} ${rh.at[1]}Z`, class: "rhandle" }, svg);
  for (const g of guides) {                                                   // Smart Guides: what the moving shape lined up with
    const a = P(...g.from), b = P(...g.to);
    el("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: "guide" }, svg);
    for (const q of [a, b]) el("circle", { cx: q[0], cy: q[1], r: 2, class: "guide-dot" }, svg);
  }
  if (preview) el("path", { d: preview, class: "preview" }, svg);
  camView.shade(C, (t, a) => el(t, a, svg));
  gizmo.render(); stroke.sync(); aligner.sync(); panels.sync(); layers.sync(); repeater.sync(screenAxes(), towardView(C)); setCursor();
}

/* ---------- picking ---------- */
/** Is a point inside this mask, as drawn? */
const maskedIn = (id: number, x: number, y: number) => fills.some((f) => f.id === id && ringsOf(maskLids.get(id) ?? f.d).filter((r) => inRing(r, x, y)).length % 2 === 1);
/** The lid a solid mask shows its artwork on, as last drawn (clips.ts lidOf). */
let maskLids = new Map<number, string>();
function pick([x, y]: V2): Shape | null {
  let best: { s: Shape; depth: number } | null = null;
  const masks = maskIds(doc);
  for (const f of fills) {
    if (!f.d && !f.edge) continue;
    const s = doc.shapes.find((q) => q.id === f.id)!;
    // a thin stroked path is hard to hit inside its outline: near it is enough
    const thin = s.kind === "profile" && !!s.stroke && !!s.path && !s.path.outer.closed;
    const hit = f.d ? ringsOf(f.d).some((r) => inRing(r, x, y) || (thin && nearRing(r, x, y, EDGE_PICK_PX))) : ringsOf(f.edge!).some((r) => nearRing(r, x, y, EDGE_PICK_PX));
    if (s.locked) continue;                                                    // a locked layer is not picked on the canvas
    if (masks.has(s.id) && !maskLids.has(s.id) ? !ringsOf(f.d).some((r) => nearRing(r, x, y, EDGE_PICK_PX)) : !clipsRound(doc, s).every((g) => g.clip === s.id || maskedIn(g.clip!, x, y))) continue;   // a flat mask is taken by its edge, what a mask hides not at all
    if (iso && !isoOwn(s)) continue;                                           // isolation: only what is drawn on the face
    // nearest wins; between shapes on one plane, the one drawn last (on top) wins
    if (hit && (!best || f.depth >= best.depth - 1e-6)) best = { s, depth: f.depth };
  }
  return best?.s ?? typer?.at([x, y]) ?? null;                                 // between a text's letters, its box
}
/** The shapes a selection box touches, as in Illustrator: any overlap of the box with a shape's drawn outline. */
function inBox(a: V2, b: V2): number[] { return fills.filter((f) => (f.d || f.edge) && !isLocked(f.id) && touchesBox(ringsOf(f.d || f.edge!), a, b)).map((f) => f.id); }
const isLocked = (id: number) => { const s = doc.shapes.find((q) => q.id === id); return !!s?.locked || (!!s && !!iso && !isoOwn(s)); };

/* ---------- Shape Builder (Shift+M) ---------- */
// 2D: flat regions of shapes on one plane. 3D: volume cells of overlapping solids, picked by the nearest face under the pointer.
type AnyBuilder = Builder | Builder3;
let builderCache: { key: string; b: AnyBuilder | string } | null = null, hover = -1, eraseHint = false;
let regionRings: number[][][][] = [];                                          // each region's (or cell's) outline on screen
/** The regions of the selected shapes, recomputed only when the selection or those shapes change. */
function currentBuilder(): AnyBuilder | string {
  const picked = doc.shapes.filter((s) => selected.has(s.id)), key = JSON.stringify(picked);
  if (picked.some(repeated)) return REPEAT_FIRST;
  if (picked.some(isText)) return TEXT_FIRST;
  if (picked.some(isImage)) return NO_PICTURES;
  if (picked.some((s) => maskIds(doc).has(s.id))) return RELEASE_FIRST;
  if (picked.some(isLine)) return "Shape Builder works on shapes, not lines: leave the lines out of the selection.";
  if (!builderCache || builderCache.key !== key) builderCache = { key, b: makeBuilder(bakeTaper(picked)) };
  return builderCache.b;
}
function drawRegions(P: ReturnType<typeof cam>["P"], C: ReturnType<typeof cam>["C"]) {
  const b = currentBuilder();
  if (typeof b === "string") { regionRings = []; return; }
  const lit = drag?.kind === "build" ? drag.picked : new Set(hover >= 0 ? [hover] : []), erase = drag?.kind === "build" ? drag.erase : eraseHint;
  const cls = (i: number) => "region" + (lit.has(i) ? (erase ? " erase" : " on") : "");
  if (b.kind === "3d") {
    // only the lit cells are drawn: their outline and cut edges over the figure
    const drawn = drawMeshes(P, C, b.cells.map((c) => c.mesh));
    regionRings = drawn.map((d) => ringsOf(d.fill));
    drawn.forEach((d, i) => { if (lit.has(i)) { el("path", { d: d.fill, class: cls(i) }, svg); el("path", { d: d.lines, class: "region-line" + (erase ? " erase" : "") }, svg); } });
    return;
  }
  // each region lies on the top face of the tallest shape it belongs to
  const tops = b.regions.map((g) => { const t = Math.max(...b.shapes.filter((s) => g.owners.includes(s.id)).map((s) => s.thickness)); return { ...b.plane, o: add(b.plane.o, b.plane.n, t) }; });
  regionRings = b.regions.map((g, i) => g.poly.map((r) => r.slice(0, -1).map(([x, y]) => P(...planePoint(tops[i], [x, y])) as number[])));
  regionRings.forEach((rings, i) => {
    const d = rings.map((r) => "M" + r.map((q) => q.join(" ")).join("L") + "Z").join("");
    el("path", { d, class: cls(i) }, svg);
  });
}
function regionAt([x, y]: V2): number {
  const b = currentBuilder();
  if (typeof b !== "string" && b.kind === "3d") { const { C, P } = cam(); return cellAt([x, y], b, P, towardView(C)); }
  for (let i = regionRings.length - 1; i >= 0; i--) {
    const [outer, ...holes] = regionRings[i];
    if (inRing(outer, x, y) && !holes.some((h) => inRing(h, x, y))) return i;
  }
  return -1;
}

/* ---------- pointer ---------- */
let drag: Drag | null = null, preview = "";
const DOUBLE_MS = 350;
let lastPress: { t: number; at: V2; id: number } | null = null, emptyPress = 0;

// right-click: what a text can do; Ctrl + click is the same on a Mac
const ON_MAC = /Mac/.test(navigator.platform);
const textsPicked = () => doc.shapes.filter((s) => selected.has(s.id) && isText(s)).map((s) => s.id);
svg.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (typer?.editing() != null) typer.finish();
  const hit = pick(pointer(e));
  if (hit && !selected.has(hit.id)) { selected = clickSet(doc, hit.id); render(); }
  const clipped = doc.shapes.some((s) => selected.has(s.id) && clipsRound(doc, s).length), items = [
    ...(isText(hit) ? [{ label: "Edit text", run: () => { setTool("type"); typer?.edit(hit); } }] : []),
    ...(textsPicked().length ? [{ label: "Create Outlines", keys: "⇧⌘O", run: outlineTexts }] : []),
    ...(selected.size > 1 && typeof makeClip(doc, selected) !== "string" ? [{ label: "Make Clipping Mask", keys: "⌃7", run: maskSelection }] : []),
    ...(clipped ? [{ label: "Release Clipping Mask", keys: "⌃⌥7", run: releaseSelection }] : []),
  ];
  if (items.length) contextMenu(e.clientX, e.clientY, items);
});
svg.addEventListener("pointerdown", (e) => {
  if (e.button === 2 || (ON_MAC && e.button === 0 && e.ctrlKey)) return;       // the right button opens the menu
  svg.setPointerCapture(e.pointerId);
  const p = pointer(e), { P } = cam();
  if (typer?.editing() != null && tool !== "type") typer.finish();          // a click away from a text being typed ends it
  // the hand (H, or Space held): drag pans; with Shift it turns the view in 3D, as the view cube does
  if ((spaceDown || handMode) && e.shiftKey && e.button === 0) { if (spaceDown) spacePanned = true; drag = { kind: "orbit", start: p, from: gizmoFacing() }; setCursor(); return; }
  if (e.button === 1 || spaceDown || handMode) { if (spaceDown) spacePanned = true; drag = { kind: "pan", start: p, from: [...pan] as V2 }; setCursor(); return; }
  if (e.button === 0 && !e.metaKey && gradBar.down(p)) return;                 // the gradient's bar (gradient-bar.ts)
  // R on: a rotate ring, or Shift + drag anywhere for the trackball (rotate-ui.ts)
  if (tool === "select" && rotator.hit(p, P, e.shiftKey)) { drag = { kind: "rotate" }; return; }
  if (tool === "line") { lines.down(p, e.shiftKey); return; }                 // the Line tool: a point (line-tool.ts)
  if ((isVec(tool) || tool === "direct") && vec.down(tool as VTool, e, p)) return;   // pen, curvature, anchors (vector-tools.ts)
  if (tool === "direct") { drag = { kind: "direct" }; direct.down(e, p, P); return; }
  if (tool === "select") for (const s of doc.shapes) if (selected.has(s.id) && isText(s)) {     // a text's box: scale the type, or size its area (Cmd: the type with it)
    const h = textHandles(s, P).find((q) => Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 7), start = h && screenToPlane(P, outlinePlane(s), ...p);
    if (h && start) { snapshot(); drag = { kind: "typebox", from: s, h: h.h, start }; return; }
  }
  // a selected shape's corner (not while Cmd is held: that is thickness): the round widget rounds the corners, the
  // square anchor moves that point; the widget wins where the two are close
  if (!(e.metaKey || e.ctrlKey) && tool !== "builder" && tool !== "taper" && tool !== "scissors") {
    const rh = repeatHandlesOnScreen(P).find((q) => Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 7);
    if (rh) { snapshot(); drag = { kind: "respace", id: rh.s.id, stage: rh.stage, from: stagesOf(rh.s)[rh.stage], startPx: p, dir: rh.dir }; return; }
    for (const s of doc.shapes) if (selected.has(s.id) && s.kind === "profile" && !s.glyphs) {
      const h = cornerHandles(s, P).find((q) => Math.hypot(q.widget[0] - p[0], q.widget[1] - p[1]) < 6);
      if (h) { snapshot(); drag = { kind: "radius", id: s.id, corner: h }; return; }
    }
    for (const s of doc.shapes) if (selected.has(s.id) && s.kind === "profile" && !s.glyphs) {
      // the drag is read on screen (splitDrag), so it works in every view, the shape's plane seen edge-on included
      const h = cornerHandles(s, P).find((q) => Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 6);
      if (h) { snapshot(); drag = { kind: "anchor", id: s.id, index: h.index, from: s.profile.outer.map((q) => [...q] as V2), startPx: p, from3: s.thickness, riders: ridersUp(doc, s, towardView(cam().C)) }; return; }
    }
    for (const s of doc.shapes) if (selected.has(s.id) && s.kind === "mesh") {           // a stepped solid's round widget
      const hs = meshCornerHandles(s, P), h = hs.find((q) => Math.hypot(q.widget[0] - p[0], q.widget[1] - p[1]) < 6);
      if (h) { snapshot(); drag = { kind: "meshRound", id: s.id, corner: h, keys: hs.map((q) => q.key), all: true }; return; }   // as a box: every corner alike
    }
    for (const s of doc.shapes) if (selected.has(s.id) && s.kind === "mesh") {
      const h = sideHandles(s, P, cam().C).find((q) => Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 7);
      if (h) { snapshot(); drag = { kind: "push", id: s.id, from: s.mesh, side: h.side, start: p, riders: ridersOn(doc, s.id, h.side.n, h.side.d) }; return; }
    }
    for (const s of doc.shapes) if (selected.has(s.id) && s.kind === "profile" && !s.glyphs && !cornerHandles(s, P).length) {
      const bb = bboxOnScreen(s, P), h = bb.handles.find((q) => Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 6);
      if (h) { snapshot(); drag = { kind: "scale", id: s.id, from: s.profile, path: s.path, box: bb.box, h: h.h, startPx: p, from3: s.thickness, keepHeight: h.keepHeight, riders: ridersUp(doc, s, towardView(cam().C)) }; return; }
    }
  }
  const hit = pick(p);
  const ct = cornerTurn(p, hit, e);
  if (ct) { snapshot(); drag = { kind: "cornerTurn", t: ct }; setCursor(); return; }        // just outside a corner: turn the shape (corner-turn.ts)
  if (tool === "type") { typer?.down(p, hit); return; }                 // Type (T): place or edit a text (type-tool.ts)
  if (tool === "scissors") { scissors.down(p, hit, e.altKey); return; }      // Scissors (C): cut a face into faces (scissors.ts)
  if (tool === "taper") {                                                    // Taper (E): drag on a flat face to shrink it (taper.ts)
    const t = hit ? taperStart(hit, P, towardView(cam().C), p) : "Taper: drag on a flat face of a solid";
    if (typeof t === "string") { status.textContent = t; return; }
    snapshot(); selected = new Set([t.id]); drag = { kind: "taper", t }; render(); return;
  }
  if (e.metaKey || e.ctrlKey) {                                              // Cmd + drag: thickness
    // masked artwork: its mask becomes the solid, the artwork on its lid; one picked alone is itself
    const clipOf = hit && !(selected.size === 1 && selected.has(hit.id)) ? clipsRound(doc, hit).at(-1)?.clip : undefined, to = clipOf === undefined ? hit : doc.shapes.find((s) => s.id === clipOf) ?? hit;
    if (isImage(to)) { status.textContent = "A picture stays flat: mask it with a shape (⌃7), and that shape can be given thickness."; return; }
    if (to?.kind === "profile") {
      snapshot(); selected = maskIds(doc).has(to.id) ? clickSet(doc, to.id) : new Set([to.id]); drag = { kind: "thick", start: p, id: to.id, from: to.thickness, riders: ridersUp(doc, to, towardView(cam().C)) }; render(); return;
    }
  }
  if (tool === "builder") {                                                   // Shape Builder: drag across regions (Alt erases, Shift drags a box)
    const b = currentBuilder();
    if (typeof b === "string") { status.textContent = b; return; }
    const i = regionAt(p);
    drag = { kind: "build", start: p, last: p, path: [p], picked: new Set(i >= 0 && !e.shiftKey ? [i] : []), erase: e.altKey, box: e.shiftKey };
    render(); return;
  }
  if (tool === "select") {
    if (!hit) {                                                                 // empty space: drag a selection box (Shift keeps the current selection)
      const t = performance.now();
      if (iso && t - emptyPress < DOUBLE_MS) { emptyPress = 0; leaveIso(true); return; }   // double-click outside: leave isolation
      emptyPress = t;
      const base = e.shiftKey ? new Set(selected) : new Set<number>();
      selected = new Set(base); drag = { kind: "marquee", start: p, base }; render(); return;
    }
    if (e.shiftKey && !e.altKey) {                                             // Shift-click adds to or removes from the selection
      const next = new Set(selected); if (next.has(hit.id)) next.delete(hit.id); else next.add(hit.id);
      selected = next; render(); return;
    }
    // a double-click on a shape in a group selects that shape alone (Illustrator's way into a group); read here, on the
    // second press, because the first press already selected the whole group and the browser's dblclick comes too late
    const now = performance.now(), again = lastPress && now - lastPress.t < DOUBLE_MS && lastPress.id === hit.id && Math.hypot(p[0] - lastPress.at[0], p[1] - lastPress.at[1]) < 6;
    lastPress = { t: now, at: p, id: hit.id };
    if (again && isText(hit)) { lastPress = null; setTool("type"); typer?.edit(hit); return; }        // a double-click on a text: type in it
    // a shape on its own, or one already picked out of its group: a double-click on a flat face draws on it (isolation)
    if (again && !iso && (hit.group === undefined || (selected.size === 1 && selected.has(hit.id)))) { lastPress = null; if (enterIso(hit, p)) return; }
    if (again && hit.group !== undefined && !iso) { lastPress = null; selected = new Set([hit.id]); status.textContent = "One shape in its group (double-click). Double-click a flat face of it to draw on that face. Click outside to leave."; render(); return; }
    // a click on a selected shape makes it the key object (Align) only among shapes picked one by one, not inside a group
    const wasSelected = selected.has(hit.id) && selected.size > 1 && !selectedGroup(doc, selected);
    if (!selected.has(hit.id)) selected = clickSet(doc, hit.id);               // a shape in a group: the whole group
    snapshot();
    if (e.altKey) {                                                             // Alt (Option on a Mac) + drag: duplicate, as in Illustrator
      const r = addCopies(doc, doc.shapes.filter((s) => selected.has(s.id)), (s) => s);
      doc = r.doc; selected = new Set(r.ids);
    }
    const anchor = hit.kind === "profile" ? hit.plane.o : hit.offset;
    const moving = doc.shapes.filter((s) => selected.has(s.id));
    drag = { kind: "move", start: p, plane: { ...activePlane(), o: anchor }, from: new Map(moving.map((s) => [s.id, s])), hit: hit.id, wasSelected, moved: false,
      box: unionOf(moving.map(boundsOf)), others: doc.shapes.filter((s) => !selected.has(s.id) && !s.hidden).map(boundsOf) };
    render(); return;
  }
  drag = { kind: "draw", start: p, plane: activePlane(), last: p, others: doc.shapes.map(boundsOf) };
});

svg.addEventListener("pointermove", (e) => {
  if ((isVec(tool) || tool === "direct") && vec.move(tool as VTool, e, pointer(e))) return;
  if (gradBar.move(pointer(e), e.shiftKey)) return;
  if (tool === "type" && typer?.move(pointer(e))) return;
  if (tool === "scissors" && !drag) { const q = pointer(e); scissors.move(q, pick(q), e.altKey); return; }
  if (!drag) {                                                                // Shape Builder: show the region under the pointer
    if (tool === "line") { lines.move(pointer(e), e.shiftKey); return; }
    if (tool === "select" && rotator.hover(pointer(e), cam().P, e.shiftKey)) { faceHover = null; render(); return; }
    if (tool === "select" && rotator.active()) return;
    if (tool === "select") document.body.classList.toggle("rot-corner", !!cornerTurn(pointer(e), pick(pointer(e)), e));
    if (tool === "select") { const f = faceUnder(pointer(e)); if (JSON.stringify(f?.polys) !== JSON.stringify(faceHover?.polys)) { faceHover = f; render(); } return; }
    if (tool === "direct") { const q = pointer(e), s = pick(q), f = s && faceUnder(q, s); if (JSON.stringify(f?.polys) !== JSON.stringify(faceHover?.polys)) { faceHover = f; render(); } return; }
    if (tool !== "builder") return;
    const i = regionAt(pointer(e));
    if (i !== hover || e.altKey !== eraseHint) { hover = i; eraseHint = e.altKey; render(); }
    return;
  }
  // the mouse says no button is down, yet a drag is on: its release went missing (Option+click on a Mac can lose it,
  // ). End it here, as the release would have, instead of leaving the drag stuck to the pointer.
  if (e.pointerType === "mouse" && e.buttons === 0) { finishDrag(e); return; }
  const p = pointer(e), { P } = cam();
  if (drag.kind === "direct") { direct.move(e, p, P); return; }
  if (drag.kind === "cornerTurn") {
    const r = turnedTo(drag.t, P, p, e.shiftKey);
    if (!r) return;
    doc = { ...doc, shapes: doc.shapes.map((q) => (q.id === r.s.id ? r.s : q)) };
    status.textContent = `Turned ${r.deg}°. Shift: steps of 15°. R turns it in 3D.`;
    render(); return;
  }
  if (drag.kind === "typebox") {                                                // Shift keeps the proportions, Alt works from the middle
    const d = drag, b = screenToPlane(P, outlinePlane(d.from), ...p), now = doc.shapes.find((q) => q.id === d.from.id), whole = e.metaKey || e.ctrlKey;
    if (!b || !isText(now)) return;
    const next = dragHandle(d.from, d.h, seenPx(d.from.text, [b[0] - d.start[0], b[1] - d.start[1]]), e.shiftKey, e.altKey, whole), area = !!next.text.area && !whole;
    // an area keeps the letters it has until they are laid out in its new width
    const s = area ? { ...next, ...(now.text.size === next.text.size ? { glyphs: now.glyphs, profile: now.profile, text: { ...next.text, box: now.text.box } } : {}) } : next;
    doc = { ...doc, shapes: doc.shapes.map((q) => (q.id === s.id ? s : q)) };
    if (area) void typer?.layout(s.id);
    status.textContent = area ? `Text area ${Math.round(s.text.area!.w)} × ${Math.round(s.text.area!.h)} px. Cmd: scale the type with it.` : `Type size ${Math.round(s.text.size * 100) / 100} px` + (Math.abs((s.text.stretch ?? 1) - 1) > 0.005 ? `, ${Math.round((s.text.stretch ?? 1) * 100)}% wide` : "") + ". Shift keeps the proportions.";
    render(); return;
  }
  if (drag.kind === "meshRound") { const d = drag; doc = { ...doc, shapes: doc.shapes.map((q) => (q.id === d.id && q.kind === "mesh" ? meshRoundTo(q, d.corner, d.keys, d.all || e.shiftKey, P, p) : q)) }; render(); return; }
  if (drag.kind === "rotate") { rotator.dragTo(p, P, cam().C, e.metaKey || e.ctrlKey); return; }
  if (drag.kind === "orbit") { turnTo(turned(drag.from, p[0] - drag.start[0], p[1] - drag.start[1])); return; }
  if (drag.kind === "build") {
    const d = drag;
    if (d.box) {
      d.picked = new Set(regionRings.flatMap((rings, i) => (touchesBox(rings, d.start, p) ? [i] : [])));
      preview = `M${d.start[0]} ${d.start[1]}L${p[0]} ${d.start[1]}L${p[0]} ${p[1]}L${d.start[0]} ${p[1]}Z`;
    } else {
      // every region the pointer passes over, sampled every few pixels so a fast drag skips none
      const n = Math.max(1, Math.ceil(Math.hypot(p[0] - d.last[0], p[1] - d.last[1]) / 3));
      for (let k = 1; k <= n; k++) { const i = regionAt([d.last[0] + ((p[0] - d.last[0]) * k) / n, d.last[1] + ((p[1] - d.last[1]) * k) / n]); if (i >= 0) d.picked.add(i); }
      d.last = p; d.path.push(p);
      preview = "M" + d.path.map((q) => q.join(" ")).join("L");
    }
    render(); return;
  }
  if (drag.kind === "pan") { pan = [drag.from[0] + p[0] - drag.start[0], drag.from[1] + p[1] - drag.start[1]]; render(); return; }
  if (drag.kind === "marquee") {
    const [sx, sy] = drag.start;
    selected = new Set([...drag.base, ...inBox(drag.start, p).flatMap((id) => [...clickSet(doc, id)])]);   // groups come whole
    preview = `M${sx} ${sy}L${p[0]} ${sy}L${p[0]} ${p[1]}L${sx} ${p[1]}Z`;
    render(); return;
  }
  if (drag.kind === "draw") {
    const d = drag;
    if (spaceDown) d.start = [d.start[0] + p[0] - d.last[0], d.start[1] + p[1] - d.last[1]];   // Space: move the shape while drawing
    d.last = p;
    const ring = drawnRing(P, d, p, e);
    preview = ring ? "M" + ring.map((q) => P(...planePoint(d.plane, q)).join(" ")).join("L") + "Z" : "";
    render(); return;
  }
  if (drag.kind === "move") {
    const mv = drag, a = screenToPlane(P, mv.plane, ...mv.start), b = screenToPlane(P, mv.plane, ...p);
    if (!a || !b) return;
    let d: V3 = sub(planePoint(mv.plane, b), planePoint(mv.plane, a));
    if (Math.hypot(p[0] - mv.start[0], p[1] - mv.start[1]) > 3) mv.moved = true;
    guides = [];
    if (guidesOn && !(e.shiftKey || snapOn)) {                                  // Smart Guides: line up with the other shapes
      const r = snapMove(mv.box, mv.others, d, reachIn(P, mv.plane, SNAP_PX));
      d = r.d; guides = r.guides;
    }
    doc.shapes = doc.shapes.map((s) => {
      const from = mv.from.get(s.id);
      if (!from) return s;
      let moved = translate(from, d);
      if (e.shiftKey || snapOn) {                                               // Shift (or Snap to Grid on): land the shape on the grid
        const o = moved.kind === "profile" ? moved.plane.o : moved.offset, snapped = o.map((x, a) => (Math.abs(mv.plane.n[a]) > 0.5 ? x : Math.round(x / GRID) * GRID)) as V3;   // only along the plane it moves in: height changes only when dragged up (Front / Side)
        moved = translate(moved, sub(snapped, o));
      }
      return moved;
    });
    render(); return;
  }
  if (drag.kind === "thick") { thickTo(drag, p, e.shiftKey || snapOn, P); render(); return; }
  if (drag.kind === "taper") {
    const t = aimTaper(drag.t, p), k = taperScale(t, p);
    drag.t = t;
    doc.shapes = doc.shapes.map((q) => (q.id === t.id ? tapered(q, t, k) : q));
    status.textContent = Math.round(k * 100) === 0 ? "Taper: one point. Drag on it again to open it" : `Taper: face at ${Math.round(k * 100)}% of its size`;
    render(); return;
  }
  if (drag.kind === "radius") {
    const s = doc.shapes.find((q) => q.id === (drag as { id: number }).id) as ProfileShape;
    const top = outlinePlane(s);
    const b = screenToPlane(P, top, ...p);
    if (!b) return;
    // distance along the corner's bisector, past the widget's resting gap, is the arc centre's distance: r = t sin(half angle)
    const c = drag.corner, t = (b[0] - c.corner[0]) * c.dir[0] + (b[1] - c.corner[1]) * c.dir[1] - c.gap;
    // the Selection tool rounds every corner alike, and every selected shape takes the same radius
    const r = Math.max(0, t * c.sinHalf);
    doc.shapes = doc.shapes.map((q) => {
      if (q.kind !== "profile" || (q.id !== s.id && !selected.has(q.id))) return q;
      const { radii: _, ...rest } = q;
      return { ...rest, radius: r };
    });
    render(); return;
  }
  if (drag.kind === "respace") {                                               // the repeat handle: drag along its axis to space the copies
    const dr = drag, l2 = dr.dir[0] ** 2 + dr.dir[1] ** 2;
    if (l2 < 1e-9) return;
    const t = ((p[0] - dr.startPx[0]) * dr.dir[0] + (p[1] - dr.startPx[1]) * dr.dir[1]) / l2;
    doc.shapes = doc.shapes.map((s) => (s.id === dr.id ? withRepeats(s, stagesOf(s).map((r, i) => (i === dr.stage ? respace(r, dr.from, t, GRID, e.shiftKey || snapOn) : r))) : s));
    render(); return;
  }
  if (drag.kind === "push") {                                                  // push or pull a solid's side along its normal
    const dr = drag, s = doc.shapes.find((q) => q.id === dr.id) as MeshShape;
    const o = P(0, 0, 0), q = P(...dr.side.n), dir: V2 = [q[0] - o[0], q[1] - o[1]], l2 = dir[0] ** 2 + dir[1] ** 2;
    if (l2 < 1e-6) return;                                                     // the side faces straight at the viewer: no screen direction to drag along
    let t = ((p[0] - dr.start[0]) * dir[0] + (p[1] - dr.start[1]) * dir[1]) / l2;
    if (e.shiftKey || snapOn) t = Math.round(t / GRID) * GRID;                  // Shift (or Snap to Grid on): whole grid steps
    const mesh = pushSide(dr.from, dr.side, t);
    if (mesh) { s.mesh = mesh; doc.shapes = carry(doc.shapes, dr.riders, dr.side.n, t); }
    render(); return;
  }
  if (drag.kind === "scale") {                                                 // bounding box: Shift keeps proportions, Alt from the centre
    // the drag is split among the box's own ways and the shape's normal, so one drag can resize and raise together
    const dr = drag, s = doc.shapes.find((q) => q.id === dr.id) as ProfileShape;
    const ways: V3[] = [s.plane.u, s.plane.v, s.plane.n], live = [dr.h[0] !== 0, dr.h[1] !== 0, !dr.keepHeight && !isImage(s)];
    const c = splitDrag([p[0] - dr.startPx[0], p[1] - dr.startPx[1]], ways.map((w, i) => (live[i] ? onScreen(P, s.plane.o, w) : [0, 0] as V2)), [false, false, dr.from3 <= 0.01]);
    const to = resizeBox(dr.box, dr.h, [c[0], c[1]], e.shiftKey, e.altKey);
    s.profile = dr.path ? syncProfile({ ...s, path: scalePath(dr.path, dr.box, to) }).profile : scaleProfile(dr.from, dr.box, to);
    if (dr.path) s.path = scalePath(dr.path, dr.box, to);
    s.thickness = raised(dr.from3, c[2], e.shiftKey || snapOn, GRID);
    doc.shapes = carry(doc.shapes, dr.riders, s.plane.n, s.thickness - dr.from3);
    render(); return;
  }
  if (drag.kind === "anchor") {
    // a corner drag moves both of its edges, each parallel to itself (never skews), and raises or lowers the shape:
    // the screen drag is split among the two edges' directions and the normal
    const dr = drag, s = doc.shapes.find((q) => q.id === dr.id) as ProfileShape;
    const r = dr.from, k = r.length, i = dr.index, prev = (i + k - 1) % k, snap = e.shiftKey || snapOn;
    const unit = (a: V2, b: V2): V2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    let e1 = unit(r[prev], r[i]), e2 = unit(r[i], r[(i + 1) % k]);
    if (Math.abs(e1[0] * e2[1] - e1[1] * e2[0]) < 0.05) { e1 = [1, 0]; e2 = [0, 1]; }  // a straight corner: the plane's own axes
    const w3 = (q: V2): V3 => add(scale3(s.plane.u, q[0]), s.plane.v, q[1]);
    const c = splitDrag([p[0] - dr.startPx[0], p[1] - dr.startPx[1]], [w3(e1), w3(e2), s.plane.n].map((w) => onScreen(P, s.plane.o, w)), [false, false, dr.from3 <= 0.01]);
    const d: V2 = [e1[0] * c[0] + e2[0] * c[1], e1[1] * c[0] + e2[1] * c[1]];
    let ring: V2[] = r;
    for (const j of [prev, i]) {
      let t = edgeShift(ring, j, d);
      if (snap) t = Math.round(t / GRID) * GRID;                                // Shift (or Snap to Grid on): whole grid steps
      ring = moveEdge(ring, j, t) ?? ring;                                      // an edge that would fold the shape stays put
    }
    s.profile = { ...s.profile, outer: ring };
    s.thickness = raised(dr.from3, c[2], snap, GRID);
    doc.shapes = carry(doc.shapes, dr.riders, s.plane.n, s.thickness - dr.from3);
    render(); return;
  }
});

svg.addEventListener("pointerup", (e) => { if (gradBar.up()) return; if (tool === "type" && typer?.up()) return; if (tool === "scissors" && scissors.up()) return; if (!vec.up(tool as VTool)) finishDrag(e); });
// a release outside the canvas (or one the canvas never got) still ends the drag
window.addEventListener("pointerup", (e) => { if (gradBar.up()) return; if (tool === "type" && typer?.up()) return; if (tool === "scissors" && scissors.up()) return; if (!vec.up(tool as VTool)) finishDrag(e); });
function finishDrag(e: PointerEvent) {
  if (!drag) return;
  const p = pointer(e), { P } = cam();
  if (drag.kind === "direct" && direct.up()) pickWithin(p, e.shiftKey);
  if (drag.kind === "rotate") rotator.release();
  // a click (no drag) on the one selected box: the face under the pointer becomes the one whose corners round
  if (drag.kind === "move" && !drag.moved && !drag.wasSelected && selected.size === 1 && selected.has(drag.hit)) pickFace(p);
  if (drag.kind === "move" && !drag.moved && drag.wasSelected) {               // a click on a shape already selected: it becomes the key object
    keyId = keyId === drag.hit ? null : drag.hit;
    status.textContent = keyId === null ? "Key object off" : "Key object: the others line up on it";
  }
  if (drag.kind === "draw") {
    const ring = drawnRing(P, drag, p, e);
    if (ring && Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) > 4) {
      snapshot();
      // the plane's origin sits at the shape's first corner, so a shape snaps and moves by its corner
      const o = planePoint(drag.plane, ring[0]), pl: Plane = { ...drag.plane, o };
      const flat: ProfileShape = { id: doc.nextId++, kind: "profile", profile: { outer: ring.map((q) => [q[0] - ring[0][0], q[1] - ring[0][1]] as V2), holes: [] }, plane: pl, thickness: 0, radius: 0 };
      const s: ProfileShape = tool === "ball" ? { ...flat, ball: true, thickness: ballHeight(flat) } : flat;   // the Ball tool: drawn round
      doc.shapes.push(s); selected = new Set([s.id]);
    }
  }
  if (drag.kind === "build" && drag.picked.size) {
    const b = currentBuilder();
    if (typeof b !== "string") {
      snapshot();
      const mode = drag.erase ? "erase" : "merge", made: { removed: number[]; added: Shape[] } = b.kind === "3d"
        ? builderApply3d(b, [...drag.picked], mode, () => doc.nextId++) : builderApply(b, [...drag.picked], mode, () => doc.nextId++);
      const r = { removed: made.removed, added: editable(made.added) };
      // the new pieces take the place of the first shape they came from, so the drawing order stays
      const gone = new Set(r.removed), at = doc.shapes.findIndex((s) => gone.has(s.id));
      const kept = doc.shapes.filter((s) => !gone.has(s.id)), before = doc.shapes.slice(0, at).filter((s) => !gone.has(s.id)).length;
      doc.shapes = [...kept.slice(0, before), ...r.added, ...kept.slice(before)];
      selected = new Set(r.added.map((s) => s.id));
    }
  }
  drag = null; preview = ""; hover = -1; guides = []; settle(); setCursor(); render();
}

/** The outline being drawn, its corners snapped by Smart Guides to where other shapes start, end or have their centre. */
function drawnRing(P: ReturnType<typeof cam>["P"], d: { start: V2; plane: Plane; others: Bounds[] }, p: V2, e: PointerEvent): V2[] | null {
  const a = screenToPlane(P, d.plane, ...d.start), b = screenToPlane(P, d.plane, ...p);
  if (!a || !b) return null;
  guides = [];
  if (!guidesOn || !d.others.length) return ringFor(a, b, e.shiftKey, e.altKey, roundTool());
  const reach = reachIn(P, d.plane, SNAP_PX), pl = d.plane;
  const snap = (q: V2): V2 => {
    const r = snapPoint(planePoint(pl, q), d.others, reach), w = sub(r.p, pl.o);
    guides.push(...r.guides);
    return [dot(w, pl.u), dot(w, pl.v)];
  };
  return ringFor(e.altKey ? a : snap(a), snap(b), e.shiftKey, e.altKey, roundTool());
}
/** Ellipse and Ball draw round outlines. */
const roundTool = () => tool === "ellipse" || tool === "ball";
/** Thickness from a drag along the shape's normal on screen (Cmd + drag, or a handle dragged up the normal). */
function thickTo(d: { start: V2; id: number; from: number; riders: Rider[] }, p: V2, snap: boolean, P: ReturnType<typeof cam>["P"]) {
  const s = doc.shapes.find((q) => q.id === d.id) as ProfileShape;
  const o = P(...s.plane.o), q = P(...add(s.plane.o, s.plane.n, 1)), dir: V2 = [q[0] - o[0], q[1] - o[1]], l2 = dir[0] ** 2 + dir[1] ** 2;
  const dx = p[0] - d.start[0], dy = p[1] - d.start[1];
  let t = l2 > 1e-6 ? d.from + (dx * dir[0] + dy * dir[1]) / l2 : d.from - dy / zoom;
  if (snap) t = Math.round(t / GRID) * GRID;
  s.thickness = Math.max(0, t);
  doc.shapes = carry(doc.shapes, d.riders, s.plane.n, s.thickness - d.from);   // what lies on its lid stays on it
}
/* ---------- keys and buttons: Adobe Illustrator's default shortcuts, for what this tool has ---------- */
let keyId: number | null = null, guidesOn = true, guides: Guide[] = [];
const SNAP_PX = 6;   // how near on screen a Smart Guide pulls
let typer: ReturnType<typeof typeTool> | null = null;
let spaceDown = false, handMode = false, spaceAt = 0, spacePanned = false, gridOn = true, snapOn = false, clip: Shape[] = [], clipFrom: Doc | null = null, lastBool: HTMLButtonElement | null = null;
const cmd = (e: KeyboardEvent) => e.metaKey || e.ctrlKey;
/**
 * A face under the pointer: `hit` when it is a box face a face click rounds (box-face.ts, mesh-corners.ts); any
 * other solid's face (a round side, a rounded corner) is still picked to be coloured (face-pick.ts).
 */
const faceMesh = (s: Shape) => (s.kind === "profile" ? baseMeshOf(s) : meshOf(s));
/** What is one piece in the view now (fill.ts). */
const keysOf = (m: ReturnType<typeof meshOf>) => { const { P, C } = cam(); return pieceKeys(P, C, m, lookNow().front); };
/** The picked side for the Fill box: a solid's (a flat shape is all one side). */
function pickedSide() {
  const s = faceSel && soleShape();
  if (!faceSel || !s || s.id !== faceSel.id || (s.kind === "profile" && s.thickness <= 0.01)) return null;
  const { id, n, part } = faceSel, m = faceMesh(s), keys = keysOf(m);
  return { id, n, part, same: (b: { n: V3; part?: string }) => samePiece(m, keys, { n, part }, b) };
}
type FacePick = { id: number; n: V3; part?: string; polys: V2[][]; hit: FaceHit | null };
let faceHover: FacePick | null = null;
function faceUnder(p: V2, s: Shape | null = soleShape()): FacePick | null {
  if (s?.kind === "profile" && s.thickness <= 0.01) return null;               // a flat shape has no sides to pick
  const { P, C } = cam(), toward = towardView(C);
  if (!s || isLine(s)) return null;
  const hit = s.kind === "profile" ? faceAt(s, P, toward, p) : meshFaceAt(s, P, toward, p);
  const mesh = faceMesh(s), surf = surfaceAt(mesh, P, toward, p, keysOf(mesh));
  if (!surf) return null;
  return { id: s.id, n: hit ? hit.n : surf.n, part: surf.part, polys: surf.polys, hit };
}
const polysPath = (polys: V2[][]) => polys.map((r) => "M" + r.map((q) => q.join(" ")).join("L") + "Z").join("");
/**
 * The face picked with a face click, kept so the Fill box colours that face alone; cleared by
 * Esc, by another selection or tool, and when the shape no longer has a face that way.
 */
let faceSel: { id: number; n: V3; part?: string } | null = null;
/** The picked face on screen now, or null (and the pick is dropped) when it is gone. */
function faceSelPoly(P: ReturnType<typeof cam>["P"], C: ReturnType<typeof cam>["C"]): V2[][] | null {
  const s = faceSel && soleShape();
  if (!faceSel || !s || s.id !== faceSel.id || isLine(s)) { faceSel = null; return null; }
  const polys = surfaceOf(faceMesh(s), faceSel, P, towardView(C), keysOf(faceMesh(s)));
  if (!polys) faceSel = null;
  return polys;
}
const SIDE_PICKED = "Side picked: a colour, a gradient or a pattern in the Fill box goes to it alone, ∅ takes it off. Esc: the whole object again.";
/** Direct Selection's click on no point: the shape under it, alone out of its group, and the side clicked (Shift: adds the shape or takes it away). */
function pickWithin(p: V2, shift: boolean) {
  const hit = pick(p);
  faceSel = null; faceHover = null;
  if (!hit) return;
  if (shift) { const next = new Set(selected); if (!next.delete(hit.id)) next.add(hit.id); selected = next; return; }
  selected = new Set([hit.id]);
  const solid = hit.kind === "mesh" || hit.thickness > 0.01, f = solid ? faceUnder(p, hit) : null;
  faceSel = f && { id: hit.id, n: f.n, part: f.part };
  status.textContent = f ? SIDE_PICKED : hit.group !== undefined ? "One shape of its group picked: colour it, or press V and drag to move it alone." : "Shape picked. Click or drag its points to change it.";
}
/** Click on a face of the selected box: push the box from that face, so its anchors and rounding act there. */
function pickFace(p: V2) {
  const pick = faceUnder(p), s = soleShape(), f = pick?.hit ?? null;
  faceSel = pick && s ? { id: s.id, n: pick.n, part: pick.part } : null;
  if (pick && !f) { faceHover = null; status.textContent = SIDE_PICKED; return; }
  // turning the box to this face would take off the rounding it has: then the click only picks the side
  const keeps = s?.kind === "profile" ? f?.face.axis === 2 || !(s.radius > 0 || s.radii?.some((r) => r > 0)) : !Object.values(s?.cornerRadii ?? {}).some((r) => r > 0) || ["x", "y", "z"][f?.face.axis ?? 2] === (s?.roundAxis ?? "z");
  if (f && !keeps) { faceHover = null; status.textContent = SIDE_PICKED; return; }
  if (f && s && s.kind === "mesh") { const r = roundFace(s, f.face.axis); doc.shapes = doc.shapes.map((q) => (q.id === s.id ? r.shape : q)); faceHover = null; status.textContent = r.say; return; }
  if (!f || !s || s.kind !== "profile") return;
  const next = pushFrom(s, f.face);
  if (!next || next === s) return;
  doc.shapes = doc.shapes.map((q) => (q.id === s.id ? next : q));
  faceHover = null;
  status.textContent = "Drag the small circles to round this face's corners; a colour in the Fill box goes to this face alone.";
}
const NO_PICTURES = "Pictures cannot be merged or cut: use a clipping mask (⌃7).", RELEASE_FIRST = "One of these is a clipping mask: release it first (⌃⌥7).";
const TEXT_FIRST = "A text is not shapes yet: right-click it and choose Create Outlines (⇧⌘O) first.";
const REPEAT_FIRST = "A repeated shape takes part as its copies: Expand it first (Repeat, in the Shapes box).";
/** The one selected shape, if exactly one is selected. */
function soleShape(): Shape | null {
  return selected.size === 1 ? doc.shapes.find((s) => selected.has(s.id)) ?? null : null;
}
/** The shape with these repeats (none: back to the one shape); the single `repeat` older documents kept is folded in. */
function withRepeats<T extends Shape>(s: T, stages: Repeat[]): T {
  const { repeat: _r, repeats: _rs, ...rest } = s;
  return (stages.length ? { ...rest, repeats: stages } : rest) as T;
}
function setRepeats(id: number, stages: Repeat[]) {
  snapshot(); doc.shapes = doc.shapes.map((s) => (s.id === id ? withRepeats(s, stages) : s)); render();
}
const repeated = (s: Shape) => copiesOf(stagesOf(s)) > 1;
/** The spacing handles of the one selected repeated shape, one per repeat, on screen, each with the screen direction
 * of one unit of its spacing. Each is placed on what the repeats before it made. */
function repeatHandlesOnScreen(P: ReturnType<typeof cam>["P"]): Array<{ s: Shape; stage: number; at: V2; dir: V2 }> {
  const s = soleShape();
  if (!s || tool === "builder") return [];
  return repeatHandles(baseMeshOf(s), stagesOf(s)).map((h) => {
    const a = P(...h.at), b = P(...add(h.at, h.dir));
    return { s, stage: h.stage, at: a as V2, dir: [b[0] - a[0], b[1] - a[1]] as V2 };
  });
}
/** Solids that are still straight extrusions become outlines again (prism.ts), so they get corners to drag. */
function editable(shapes: Shape[]): Shape[] {
  return shapes.flatMap((s): Shape[] => (s.kind === "mesh" ? asProfiles(s, () => doc.nextId++) ?? [s] : [s]));
}
/** Solids already in the drawing (made before this, or loaded) get the same treatment once; geometry is unchanged. */
const tried = new WeakSet<object>();
function tidySolids() {
  if (!doc.shapes.some((s) => s.kind === "mesh" && !tried.has(s.mesh))) return;
  doc.shapes = doc.shapes.flatMap((s): Shape[] => {
    if (s.kind !== "mesh" || tried.has(s.mesh) || stagesOf(s).length) return [s];
    tried.add(s.mesh);
    const ps = asProfiles(s, () => doc.nextId++);
    if (ps && selected.has(s.id)) selected = new Set([...selected, ...ps.map((p) => p.id)]);
    return ps ?? [s];
  });
}
/** Arrange (Cmd+] / Cmd+[, Shift: to the front / back): move the selection through the layer order. */
function arrange(how: Arrange) {
  if (!selected.size) return;
  snapshot(); doc.shapes = arrangeShapes(doc.shapes, selected, how); render();
}
function pasteShapes(offset: number) {
  if (!clip.length || !clipFrom) return;
  const from = clipFrom, host = iso && doc.shapes.find((s) => s.id === iso!.id);
  snapshot();
  const own = (s: Shape): Shape => { const { on: _on, out: _out, ...rest } = s; return rest as Shape; };
  // a face isolated: what is pasted goes on that face (isolate.ts layOnFace), masked artwork centred by its mask
  const masks = maskIds(from), shown = clip.filter((s) => masks.has(s.id) || !clipsRound(from, s).length), lay = iso ? layOnFace(clip, iso.plane, readingOf(iso.plane, cam().P), shown.length ? shown : clip, host ? meshPoints(meshOf(host)) : []) : null;
  const r = addCopies(doc, clip, (s) => (lay ? lay(own(s)) : translate(iso ? own(s) : s, [offset, offset, 0])), from);
  doc = r.doc; selected = new Set(r.ids); render();
}
/** Moves the selection one step in a screen direction, measured on the view's plane: 1 unit, 10 with Shift. */
function nudge(dx: number, dy: number, step: number) {
  if (!selected.size) return;
  const { P } = cam(), pl = activePlane(), [w, h] = size(), c: V2 = [w / 2, h / 2];
  const a = screenToPlane(P, pl, ...c), b = screenToPlane(P, pl, c[0] + dx, c[1] + dy);
  if (!a || !b) return;
  const d = sub(planePoint(pl, b), planePoint(pl, a)), l = Math.hypot(...d) || 1;
  snapshot();
  doc.shapes = doc.shapes.map((s) => (selected.has(s.id) ? translate(s, [(d[0] / l) * step, (d[1] / l) * step, (d[2] / l) * step]) : s));
  render();
}
/* ---------- isolation mode (isolate.ts) ---------- */
const isoBar = document.getElementById("isobar");
document.getElementById("isoexit")?.addEventListener("click", () => leaveIso(true));
/** Double-click on `s` at `p`: draw on the flat face there. False when no face is under the pointer. */
function enterIso(s: Shape, p: V2): boolean {
  if (isLine(s)) return false;
  const { P, C } = cam(), toward = towardView(C), mesh = faceMesh(s), surf = surfaceAt(mesh, P, toward, p, keysOf(mesh));
  if (!surf) return false;
  const plane = facePlane(mesh, surf.n);
  if (!plane) {                                                                // a rounded side: no drawing on it, but it can be cut
    if (!cuttable(s)) { status.textContent = "Drawing on a face works on flat faces: this side is curved."; return true; }
    selected = new Set([s.id]); setTool("scissors"); return true;
  }
  const f: V3 = [-plane.n[0], -plane.n[1], -plane.n[2]];                     // the face's outward normal
  const group = s.group, onFace = (q: Shape) => q.id !== s.id && group !== undefined && chainOf(doc, q.group).includes(group) && q.kind === "profile"
    && dot(q.plane.n, plane.n) > 0.9999 && Math.abs(dot(sub(q.plane.o, plane.o), plane.n)) < 2 * LIFT;
  iso = { id: s.id, plane, facing: faceOn(f), startId: doc.nextId, own: new Set(doc.shapes.filter(onFace).map((q) => q.id)), prev: { view, orbit, zoom, pan } };
  faceSel = null; selected = new Set(); drag = null; preview = "";
  // the face fills most of the view
  const pts = mesh.faces.filter((q) => dot(q.n, f) > 0.9999 * Math.hypot(...q.n)).flatMap((q) => q.outer);
  pan = [0, 0];
  const { P: P1 } = cam(), sp = pts.map((q) => P1(...q)), [w, h] = size(), xs = sp.map((q) => q[0]), ys = sp.map((q) => q[1]);
  const k = Math.min((w * 0.6) / (Math.max(...xs) - Math.min(...xs) || 1), (h * 0.6) / (Math.max(...ys) - Math.min(...ys) || 1));
  zoom = Math.max(0.2, Math.min(8, zoom * k));
  const { P: P2 } = cam(), mid = pts.reduce<V3>((a, q) => add(a, q), [0, 0, 0]).map((x) => x / pts.length) as V3, at = P2(...mid);
  pan = [w / 2 - at[0], h / 2 - at[1]];
  isoBar?.removeAttribute("hidden");
  status.textContent = "Drawing on this face, seen straight on. What you draw sticks to the object. Esc or double-click outside to leave.";
  render(); return true;
}
/** Leave isolation: what was drawn joins the object's group (`keep`), and the view goes back to where it was. */
function leaveIso(keep: boolean) {
  const it = iso;
  if (!it) return;
  iso = null;
  isoBar?.setAttribute("hidden", "");
  const added = doc.shapes.filter((q) => q.id >= it.startId).map((q) => q.id);
  if (keep && added.length && doc.shapes.some((q) => q.id === it.id)) { snapshot(); doc = attach(doc, it.id, added, [-it.plane.n[0], -it.plane.n[1], -it.plane.n[2]]); }
  ({ view, orbit, zoom, pan } = it.prev);
  selected = doc.shapes.some((q) => q.id === it.id) ? clickSet(doc, it.id) : new Set();
  status.textContent = added.length && keep ? "Back to the object: what you drew is grouped with it." : "Back to the object.";
  render();
}
function fitAll() {
  const { P } = cam(), pts = doc.shapes.flatMap((s) => meshPoints(meshOf(s)).map((p) => P(...p)));
  if (!pts.length) { pan = [0, 0]; render(); return; }
  const [w, h] = size(), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const bw = Math.max(...xs) - Math.min(...xs) || 1, bh = Math.max(...ys) - Math.min(...ys) || 1, k = Math.min((w * 0.8) / bw, (h * 0.8) / bh);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  zoom = Math.max(0.2, Math.min(8, zoom * k));
  pan = [(pan[0] + w / 2 - cx) * k, (pan[1] + h / 2 - cy) * k];
  render();
}
window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;                         // typing a name
  if (typer?.editing() != null && typer.key(e)) return;                      // typing into a text takes the keys
  const k = e.key.toLowerCase();
  if (rotator.key(e.key)) { e.preventDefault(); return; }                   // X, Y, Z while rotating: that axis
  if (tool === "line" && lines.key(e)) return;
  if ((isVec(tool) || tool === "direct") && vec.key(tool as VTool, e)) return;   // Enter / Esc / Backspace while drawing a path; Delete on anchors
  if (e.key === "Tab" && e.shiftKey) { e.preventDefault(); if (!e.repeat) panels.toggleAll(); return; }   // Shift+Tab: shrink or open every box                              // Enter / Esc / Backspace while drawing a line
  if (k === "r" && !e.metaKey && !e.ctrlKey && !e.altKey) { rotator.toggle(); return; }   // R: the rotate rings
  if (e.key === " ") {                                                       // Space: hand while held (a quick tap turns it on or off)
    e.preventDefault();
    if (!e.repeat && !spaceDown) { spaceDown = true; spaceAt = performance.now(); spacePanned = false; setCursor(); }
    return;
  }
  if (e.key === "Alt" && tool === "builder") { eraseHint = true; render(); return; }   // Shape Builder: Alt shows the erase colour
  if (cmd(e)) {
    if (k === "z") { e.preventDefault(); undoStep(!e.shiftKey); return; }    // Undo, Shift: Redo
    if (k === "y") { e.preventDefault(); undoStep(false); return; }          // Redo (as on Windows)
    if (k === "a") { e.preventDefault(); selected = e.shiftKey ? new Set() : new Set(doc.shapes.filter((s) => !s.hidden && !s.locked && (!iso || isoOwn(s))).map((s) => s.id)); render(); return; } // Select all / Deselect
    if (k === "c" || k === "x") { e.preventDefault(); clipFrom = JSON.parse(JSON.stringify(doc)) as Doc; clip = clipFrom.shapes.filter((s) => selected.has(s.id)); if (k === "x" && clip.length) { snapshot(); doc = pruneGroups({ ...doc, shapes: doc.shapes.filter((s) => !selected.has(s.id)) }); selected.clear(); render(); } return; }
    if (k === "v") { e.preventDefault(); pasteShapes(e.shiftKey ? 0 : GRID); return; }        // Paste; Shift: Paste in place
    if (k === "f" || k === "b") { e.preventDefault(); pasteShapes(0); return; }               // Paste in front / at back: in place (depth decides order here)
    if (k === "=" || k === "+") { e.preventDefault(); zoom = Math.min(8, zoom * 1.25); render(); return; }   // Zoom in
    if (k === "-") { e.preventDefault(); zoom = Math.max(0.2, zoom / 1.25); render(); return; }               // Zoom out
    if (k === "1") { e.preventDefault(); zoom = 1; render(); return; }                                      // 100%
    if (k === "0" && e.altKey) { e.preventDefault(); fitAll(); return; }                                    // View all
    if (e.key === "'" || e.code === "Quote") { e.preventDefault(); if (e.shiftKey) { snapOn = !snapOn; status.textContent = "Snap to grid " + (snapOn ? "on" : "off"); } else { gridOn = !gridOn; render(); } return; }
    if (k === "4") { e.preventDefault(); lastBool?.click(); return; }       // Apply the last Pathfinder operation again
    if (e.code === "BracketRight" || e.code === "BracketLeft") {           // Arrange: ] forward, [ backward; Shift: to the front / back
      e.preventDefault(); arrange(e.code === "BracketRight" ? (e.shiftKey ? "front" : "forward") : (e.shiftKey ? "back" : "backward")); return;
    }
    if (k === "o" && e.shiftKey) { e.preventDefault(); if (textsPicked().length) outlineTexts(); else outlineStrokes(); return; }   // a text: Create Outlines; a path: Outline Stroke
    if (e.code === "Digit7") { e.preventDefault(); if (e.altKey) releaseSelection(); else maskSelection(); return; }   // Make / Release Clipping Mask. ⌃ is the key to name: Figma and browsers keep ⌘1 to ⌘9 for their tabs
    if (k === "g") { e.preventDefault(); if (selected.size) { snapshot(); doc = e.shiftKey ? ungroupSelection(doc, selected) : groupSelection(doc, selected); render(); } return; }   // Group; Shift: Ungroup
    if (k === "u") { e.preventDefault(); guidesOn = !guidesOn; status.textContent = "Smart Guides " + (guidesOn ? "on" : "off"); render(); return; }   // Smart Guides on/off
    return;
  }
  if (e.key === "F7" && e.shiftKey) { e.preventDefault(); panels.toggle("alignpanel"); return; }   // Shift+F7: shrink or open the Align panel
  // X: Fill or Stroke in front (what the picker sets); Shift+X: swap their colours, as in Illustrator.
  // While rotating, X picks the axis instead (rotator.key above takes it first).
  if (k === "x" && !e.altKey) { e.preventDefault(); if (e.shiftKey) fillUi?.swap?.(); else fillUi?.toggleTarget?.(); return; }
  if (k === "a") setTool("direct");                                       // A: Direct Selection (points)
  if (k === "v") setTool("select"); if (k === "m") setTool(e.shiftKey ? "builder" : "rect"); if (k === "l") setTool("ellipse"); if (k === "e") setTool("taper"); if (k === "c" && !e.shiftKey) setTool("scissors");
  if (k === "i") { fillUi?.eyedropper?.(); return; }  // I: the eyedropper of the Fill box
  if (k === "t") setTool("type");                                           // T: Type
  // Illustrator's keys: P Pen, \\ Line Segment, + / − add / delete anchor, Shift+C Anchor Point, Shift+~ Curvature, D 2D mode
  if (k === "p") setTool("pen"); if (e.key === "\\") setTool("line");
  if (e.key === "+" || e.key === "=") setTool("anchoradd"); if (e.key === "-" || e.key === "_") setTool("anchordel");
  if (k === "c" && e.shiftKey) setTool("anchorconvert"); if (e.key === "~" || (e.key === "`" && e.shiftKey)) setTool("curvature");
  if (k === "d") toggle2d();
  if (k === "h") { handMode = !handMode; setCursor(); }                      // H: the hand, as in Illustrator (no button)
  if (e.key === "1" && !iso && !mode2d) toggle2d();                         // 1: 2D; 2 3 4: Iso, Front, Side
  for (const [name, v] of Object.entries(VIEWS)) if (e.key === v.key) setView(name as ViewName);
  if ((e.key === "Backspace" || e.key === "Delete") && tool === "direct" && direct.remove()) return;   // Direct Selection: the points go
  if ((e.key === "Backspace" || e.key === "Delete") && selected.size) { snapshot(); doc = pruneGroups({ ...doc, shapes: doc.shapes.filter((s) => !selected.has(s.id)) }); selected.clear(); render(); }
  if (e.key === "Escape" && iso && !drag) { leaveIso(true); return; }       // Esc leaves isolation, as in Illustrator
  if (e.key === "Escape") { cancelPress(); faceSel = null; drag = null; preview = ""; handMode = false; selected.clear(); direct.clear(); rotator.clear(); setCursor(); render(); }
  const arrows: Record<string, V2> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const rep1 = soleShape();
  const rs = rep1 ? stagesOf(rep1) : [];
  if (rep1 && rs.length && (e.key === "ArrowUp" || e.key === "ArrowDown")) {   // a repeated shape: ↑ / ↓ add or take away a copy
    e.preventDefault();
    // of its last repeat; in a spiral, of its axis (its length), not of the copies to a turn
    const spiralAxis = rs.some((r) => r.mode === "circle") ? rs.findIndex((r) => r.mode !== "circle") : -1, k = spiralAxis >= 0 ? spiralAxis : rs.length - 1;
    const count = Math.max(1, Math.min(MAX_COPIES, rs[k].count + (e.key === "ArrowUp" ? 1 : -1)));
    setRepeats(rep1.id, rs.map((r, i) => (i === k ? { ...r, count } : r))); return;
  }
  if (arrows[e.key]) { e.preventDefault(); nudge(arrows[e.key][0] * 20, arrows[e.key][1] * 20, e.shiftKey ? 10 : 1); }
});
window.addEventListener("keyup", (e) => {
  if (e.key === "Alt" && isVec(tool)) vec.altUp();
  if (e.key === " ") {
    spaceDown = false;
    if (performance.now() - spaceAt < SPACE_TAP_MS && !spacePanned) handMode = !handMode;   // a tap, not a hold: toggle the hand
    setCursor();
  } if (e.key === "Alt" && tool === "builder") { eraseHint = false; render(); } });
// a key released while the window had no focus never sends keyup: clear held keys and any drag so clicks don't stay stuck panning
const releaseAll = () => { spaceDown = false; eraseHint = false; drag = null; preview = ""; cancelPress(); setCursor(); render(); };
const SPACE_TAP_MS = 250;
/** Clipping mask (Cmd+7) from the selection, its topmost shape the mask; Opt+Cmd+7 releases it (clips.ts). */
function maskSelection() {
  const made = makeClip(doc, selected);
  if (typeof made === "string") { status.textContent = made; return; }
  snapshot(); doc = made; keyId = null; status.textContent = "Masked by the top shape. A picks one object inside it or the mask's edge; ⌃⌥7 releases it."; render();
}
function releaseSelection() {
  const open = releaseClip(doc, selected);
  if (!open) { status.textContent = "Release: select a clipping mask first."; return; }
  snapshot(); doc = open; status.textContent = "Mask released: its shape is back on top."; render();
}
/** Create Outlines of the selected texts; a text that masks something stays a text, or its mask would be lost. */
function outlineTexts() {
  if (textsPicked().some((id) => maskIds(doc).has(id))) { status.textContent = RELEASE_FIRST; return; }
  void typer?.outlines(textsPicked());
}
/** Outline Stroke (Shift+Cmd+O): the selected open paths become the shapes their strokes cover. */
function outlineStrokes() {
  const open = (s: Shape): s is ProfileShape => selected.has(s.id) && s.kind === "profile" && !!s.path && !s.path.outer.closed && !!s.stroke;
  if (!doc.shapes.some(open)) { status.textContent = "Outline Stroke: select an open path with a stroke, or a text."; return; }
  snapshot();
  let next = doc.nextId;
  const shapes = doc.shapes.flatMap((s): Shape[] => (open(s) ? outlineStroke(s, () => next++) : [s])), had = new Set(doc.shapes.map((s) => s.id));
  doc = { ...doc, shapes, nextId: next };
  selected = new Set([...selected, ...shapes.filter((s) => !had.has(s.id)).map((s) => s.id)]);
  status.textContent = "Stroke outlined: it is a shape now, with editable anchors."; render();
}
/** The turn a press here would begin: V, one shape picked, nothing under the pointer, just outside a corner. */
const cornerTurn = (p: V2, hit: Shape | null, e: PointerEvent) =>
  tool !== "select" || hit || handMode || spaceDown || e.metaKey || e.ctrlKey || e.altKey || rotator.active() ? null : cornerTurnAt(soleShape(), cam().P, p);
/** The hand cursor while Space is held or the hand is on; a closed hand while dragging the artboard. */
function setCursor() {
  document.body.classList.toggle("rot-corner", drag?.kind === "cornerTurn");
  document.body.classList.toggle("hand", spaceDown || handMode);
  document.body.classList.toggle("taper", tool === "taper" || tool === "scissors");
  document.getElementById("handtool")!.setAttribute("aria-pressed", String(handMode));
  document.body.classList.toggle("grabbing", drag?.kind === "pan" || drag?.kind === "orbit");
}
window.addEventListener("blur", releaseAll);
document.addEventListener("visibilitychange", () => { if (document.hidden) releaseAll(); });
svg.addEventListener("pointercancel", releaseAll);
svg.addEventListener("wheel", (e) => { e.preventDefault(); zoom = Math.max(0.2, Math.min(8, zoom * Math.exp(-e.deltaY * 0.0015))); render(); }, { passive: false });

function setTool(t: Tool) {
  cancelPress();
  if (t !== tool) { direct.clear(); if (tool === "line") lines.leave(); if (isVec(tool)) vec.leave(); vec.clearPicked(); }
  tool = t; hover = -1; faceHover = null; faceSel = null; handMode = false; rotator.clear(); setCursor();
  // the Shape Builder: say it is on, or why it cannot work on this selection
  typer?.show(t === "type"); if (t !== "type" && typer?.editing() != null) typer.finish();
  if (t === "type") status.textContent = "Type: click and type, or drag out an area for the words to run on in; click a text to edit it.";
  if (t === "scissors") status.textContent = "Scissors: click a rounded side to cut straight across, or drag a line over any face. Option-click a cut to join it again. V to leave.";
  if (t === "taper") status.textContent = "Taper: drag on a flat face toward its centre, down to one point; drag on it again to open it. V to leave.";
  if (t === "builder") { const b = currentBuilder(); status.textContent = typeof b === "string" ? b : "Shape Builder: drag across parts to merge, click one to split it, Alt erases, Shift drags a box. V to leave."; } document.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === t))); render(); }
// 2D mode (toggle2d): on until another view is picked
let mode2d = false, viewBefore2d: ViewName = "iso";
function show2d() {
  document.body.classList.toggle("mode2d", mode2d);
  document.getElementById("mode2d")?.setAttribute("aria-pressed", String(mode2d || (view === "top" && !orbit)));   // turned to look straight down: the same view
}
function setView(v: ViewName) { if (iso) return; mode2d = false; camView.off(false); view = v; orbit = null; document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v))); show2d(); render(); }
// the Shape Builder button (Shapes panel) pressed again while it is on goes back to Select
document.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((b) => b.addEventListener("click", () => setTool(tool === "builder" && b.dataset.tool === "builder" ? "select" : (b.dataset.tool as Tool))));
document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view as ViewName)));
document.querySelectorAll<HTMLButtonElement>("[data-bool]").forEach((b) => b.addEventListener("click", () => {
  lastBool = b;
  const op = b.dataset.bool as BoolOp | "divide", picked = doc.shapes.filter((s) => selected.has(s.id));
  if (picked.length < 2) { status.textContent = "Select two or more shapes first."; return; }
  if (picked.some(isLine)) { status.textContent = "Lines have no inside to merge or cut: leave them out of the selection."; return; }
  if (picked.some(repeated)) { status.textContent = REPEAT_FIRST; return; }
  if (picked.some(isText)) { status.textContent = TEXT_FIRST; return; }
  if (picked.some(isImage)) { status.textContent = NO_PICTURES; return; }
  if (picked.some((s) => maskIds(doc).has(s.id))) { status.textContent = RELEASE_FIRST; return; }
  snapshot();
  const made = booleansAuto(op, bakeTaper(picked), () => doc.nextId++);                // 2D for flat shapes on one plane, 3D otherwise
  if (typeof made === "string") { status.textContent = made; settle(); return; }
  const result = editable(made);
  doc.shapes = [...doc.shapes.filter((s) => !selected.has(s.id)), ...result]; selected = new Set(result.map((s) => s.id)); render();
}));
// the Fill box (dock): the selected shapes' token colour and the object's depth mode and shadow (fill-panel.ts)
fillUi = fillPanel({ doc: () => doc, setDoc: (d) => { doc = d; }, selected: () => selected, snapshot, render, setView, say: (m) => { status.textContent = m; }, face: pickedSide,
  crowded: (ids) => [...ids].some((id) => faceFillsDrawn.get(id)?.some((f) => f.pattern?.capped || f.spray?.capped)) });
// the Fill box opened or folded: the gradient's bar comes or goes
let fillFolded = true;
new MutationObserver(() => { const f = document.getElementById("fillpanel")!.classList.contains("collapsed"); if (f !== fillFolded) { fillFolded = f; render(); } }).observe(document.getElementById("fillpanel")!, { attributes: true, attributeFilter: ["class"] });
// the Stroke button (toolbar): the selected shapes' line: grey, dashed, a colour or a gradient (stroke-panel.ts)
const stroke = strokePanel({ doc: () => doc, setDoc: (d) => { doc = d; }, selected: () => selected, snapshot, render });
exportsFor(() => doc, status, facingNow);
shortcutSheet();
penFlyout();
/** Pictures dropped at a point: at their own size in px, smaller when they would not fit the view, side by side. */
async function addImages(files: File[], p: V2) {
  const got: Array<{ name: string; info: ImageInfo }> = [];
  for (const f of files) {
    try { got.push({ name: f.name.replace(/\.\w+$/, "") || "Picture", info: await readImage(f) }); }
    catch (err) { status.textContent = `${f.name}: ${err instanceof Error ? err.message : "could not be read"}.`; }
  }
  const pl = activePlane(), { P } = cam(), at = screenToPlane(P, pl, ...p);
  if (!got.length) return;
  if (!at) { status.textContent = "This view sees the drawing plane edge-on: turn the view, then drop again."; return; }
  const o = P(...pl.o), pu = P(...add(pl.o, pl.u)), pv = P(...add(pl.o, pl.v)), su = Math.hypot(pu[0] - o[0], pu[1] - o[1]) || 1, sv = Math.hypot(pv[0] - o[0], pv[1] - o[1]) || 1;
  const axes: [number, number] = [pu[0] - o[0] >= 0 ? 1 : -1, pv[1] - o[1] <= 0 ? 1 : -1], view = svg.getBoundingClientRect(), FIT = 0.6;
  snapshot();
  let next = doc.nextId, x = at[0];
  const made = got.map(({ name, info }, i): ProfileShape => {
    const w0 = info.w / PX_PER_UNIT, h0 = info.h / PX_PER_UNIT, k = Math.min(1, (view.width * FIT) / (w0 * su), (view.height * FIT) / (h0 * sv)), w = w0 * k, h = h0 * k;
    if (i === 0) x -= (w / 2) * axes[0];
    const left = axes[0] > 0 ? x : x - w;
    x += (w + GRID) * axes[0];
    return { id: next++, kind: "profile", name, radius: 0, thickness: 0, fill: "#D9D9D9", image: { ...info, axes }, profile: { outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] }, plane: { ...pl, o: planePoint(pl, [left, at[1] - h / 2]) } };
  });
  doc = { ...doc, shapes: [...doc.shapes, ...made], nextId: next }; selected = new Set(made.map((s) => s.id));
  setTool("select");
  status.textContent = made.length > 1 ? `${made.length} pictures added.` : "Picture added. Put a shape on top, select both and press ⌃7 to mask it.";
  render();
}
// an .svg file dropped on the canvas: its filled outlines as flat shapes there (svg-drop.ts)
svgDrop(svg, {
  planeAt: (p) => { const pl = activePlane(), at = screenToPlane(cam().P, pl, ...p); return at && { plane: pl, at }; },
  add: (make, name) => { snapshot(); const r = withIcon(doc, make, name); doc = r.doc; selected = new Set(r.ids); setTool("select"); },
  say: (m) => { status.textContent = m; },
  addImages: (files, p) => void addImages(files, p),
  openDoc: openDocs({ load: (d) => { if (typer?.editing() != null) typer.finish(); snapshot(); doc = d; selected = new Set(); forget(); render(); fitAll(); }, say: (m) => { status.textContent = m; } }),
});
/** The camera button: the canvas as the web figure frames it (camera-view.ts). */
const camView = cameraMode({
  look: () => ({ view, orbit, zoom, pan }),
  setLook: (l) => { view = l.view; orbit = l.orbit; zoom = l.zoom; pan = l.pan; document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(!orbit && b.dataset.view === view))); },
  size,
  render: () => render(),
  stage: () => frameOf(sceneOf(doc, "camera", "camera")),
  screen: () => cam().C,
  setFrame: (v, undo) => { if (undo) snapshot(); const { frame: _f, ...rest } = doc; doc = v ? { ...rest, frame: v } : rest; },
  say: (m) => { status.textContent = m; },
}, svg);
/** Where one unit along X, Y and Z lands on screen in the current view (for the panels' 3D icons). */
const screenAxes = (): Array<[number, number]> => { const { P } = cam(), o = P(0, 0, 0); return ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).map((w) => { const q = P(...w); return [q[0] - o[0], q[1] - o[1]] as [number, number]; }); };
const aligner = alignPanel({
  picked: () => doc.shapes.filter((s) => selected.has(s.id)),
  keyId: () => keyId,
  apply: (out) => { snapshot(); const by = new Map(out.map((s) => [s.id, s])); doc.shapes = doc.shapes.map((s) => by.get(s.id) ?? s); render(); },
  say: (m) => { status.textContent = m; },
  guides: { get: () => guidesOn, set: (on) => { guidesOn = on; } },
  axes: screenAxes,
  toward: () => towardView(cam().C),
});
/** A turn of the view cube: free, unless it comes within a few degrees of a named view, which it then takes. */
const SNAP_DEG = 5, SNAP_K = 0.05;
function turnTo(f: Facing) {
  for (const [name, v] of Object.entries(VIEWS)) {
    const dAz = Math.abs(((f.az - v.az + 540) % 360) - 180);
    if ((dAz < SNAP_DEG || (v.k === 1 && f.k > 1 - SNAP_K)) && Math.abs(f.k - v.k) < SNAP_K) { setView(name as ViewName); return; }
  }
  camView.off(false);
  mode2d = false;
  orbit = f; view = "iso";                                                   // free: draw on the floor, as in Iso
  document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => b.setAttribute("aria-pressed", "false"));
  show2d(); render();
}
const gizmoFacing = (): Facing => orbit ?? { az: VIEWS[view].az, k: VIEWS[view].k };
const gizmo = viewGizmo({
  facing: gizmoFacing,
  turn: turnTo,
  face: turnTo,
  home: () => setView("iso"),
});
document.getElementById("handtool")!.addEventListener("click", () => { handMode = !handMode; setCursor(); });
const lines = lineTool({ doc: () => doc, setDoc: (d) => { doc = d; }, snapshot, render, say: (m) => { status.textContent = m; }, cam, plane: () => activePlane(), grid: () => (snapOn ? GRID : null), select: (ids) => { selected = ids; } });
// the 2D vector tools (vector-tools.ts): Pen, Curvature, add / delete / convert anchors, Direct Selection on paths
const scissors = scissorsTool({ doc: () => doc, setDoc: (d) => { doc = d; }, snapshot, render, say: (m) => { status.textContent = m; }, cam: () => { const { P, C } = cam(); return { P, toward: towardView(C) }; }, select: (id) => { selected = new Set([id]); } });
typer = typeTool({ doc: () => doc, setDoc: (d) => { doc = d; }, snapshot, settle, render, say: (m) => { status.textContent = m; },
  plane: () => activePlane(), P: () => cam().P, select: (ids) => { selected = ids; }, fill: () => fillUi?.fill?.() ?? "#FF6D00" });
const vec = vectorTools({ doc: () => doc, setDoc: (d) => { doc = d; }, snapshot, render, say: (m) => { status.textContent = m; }, cam,
  plane: () => activePlane(), grid: () => (snapOn ? GRID : null), selected: () => selected, select: (ids) => { selected = ids; },
  pick, fill: () => fillUi?.fill?.() ?? "#FF6D00" });
// 2D mode (D): the floor as a flat artboard; leaving it goes back to the view before
function toggle2d() {
  // 2D draws on the floor seen from straight above: the 2D canvas is the bottom of the 3D views, so a
  // shape drawn flat lies on the ground in Iso and pushes up when it gets a thickness
  if (!mode2d) { viewBefore2d = view === "top" ? "iso" : view; setView("top"); mode2d = true; } else { mode2d = false; setView(viewBefore2d); }
  show2d();
  status.textContent = mode2d ? "2D mode: draw flat with the Pen (P), Curvature (Shift+~), shapes and the Shape Builder. D again to leave." : "3D views again.";
}
document.getElementById("mode2d")?.addEventListener("click", toggle2d);
const rotator = rotateUi({ doc: () => doc, setDoc: (d) => { doc = d; }, selected: () => selected, snapshot, render, say: (m) => { status.textContent = m; }, prepare: () => { if (tool !== "select") setTool("select"); }, freeInside: () => true });   // press and drag inside the rings turns freely Studio, everywhere
const direct = directTool({
  doc: () => doc,
  setShapes: (shapes) => { doc.shapes = shapes; },
  snapshot,
  render,
  select: (ids) => { selected = ids; },
  corners: (s, P) => cornerHandles(s, P),
  meshCorners: (s, P) => meshCornerHandles(s, P),
  el: (tag, attrs) => { el(tag, attrs, svg); },
  snap: (e) => e.shiftKey || snapOn,
  grid: GRID,
});
const repeater = repeatPanel({
  current: soleShape,
  // a repeat turned on goes after the ones already there, placed on what they made; turned off, it goes
  toggle: (mode: RepeatMode) => {
    const s = soleShape();
    if (!s) return;
    const stages = stagesOf(s);
    if (stages.some((r) => r.mode === mode)) { setRepeats(s.id, stages.filter((r) => r.mode !== mode)); return; }
    // a circle joined to an axis makes a spiral: at least 8 copies to a turn and 12 along it, so it reads as one
    const fresh = defaultRepeat(mode, withStages(baseMeshOf(s), stages), GRID), next = [...stages, fresh];
    const ci = next.findIndex((r) => r.mode === "circle"), ai = next.findIndex((r) => r.mode !== "circle");
    const formed = ci >= 0 && ai >= 0 && (ci === next.length - 1 || ai === next.length - 1);
    setRepeats(s.id, formed ? next.map((r, i) => (i === ci ? { ...r, count: Math.max(r.count, 8) } : i === ai ? { ...r, count: Math.max(r.count, 12) } : r)) : next);
  },
  set: (i, r) => { const s = soleShape(); if (s) setRepeats(s.id, stagesOf(s).map((q, k) => (k === i ? r : q))); },
  expand: () => {
    const s = soleShape();
    if (!s || !stagesOf(s).length) return;
    snapshot();
    const parts = expandRepeat(s, () => doc.nextId++), at = doc.shapes.findIndex((q) => q.id === s.id);
    doc.shapes = [...doc.shapes.slice(0, at), ...parts, ...doc.shapes.slice(at + 1)];
    selected = new Set(parts.map((q) => q.id)); render();
  },
  remove: () => { const s = soleShape(); if (s && stagesOf(s).length) setRepeats(s.id, []); },
  say: (m) => { status.textContent = m; },
});
const layers = layersPanel({
  doc: () => doc,
  selected: () => selected,
  select: (ids) => { selected = ids; render(); },
  change: (shapes) => { snapshot(); doc.shapes = shapes; selected = new Set([...selected].filter((id) => shapes.some((s) => s.id === id && !s.hidden))); render(); },
  changeDoc: (d) => { snapshot(); doc = d; render(); },
});
const panels = dock({
  axes: screenAxes,
  toward: () => towardView(cam().C),
  // flat Illustrator-style Shapes icons wherever the camera looks straight at the drawing: the Front view
  // and the view from above, which is 2D; seen straight on the 3D icons say nothing
  flat: () => view === "front" || view === "top",
});
// once for each frame shown: a window being pulled larger says so many times over
let resized = 0;
window.addEventListener("resize", () => { resized ||= requestAnimationFrame(() => { resized = 0; render(); }); });
setTool("select"); setView("iso");                                         // V (Selection) is the tool on opening; A picks points

// for checking the editor from the browser console (read-only)
(window as unknown as { filluxDoc: () => Doc }).filluxDoc = () => JSON.parse(JSON.stringify(doc));
/** Where a shape is on screen (centre of its outline), for checking the editor from the console. */
(window as unknown as { filluxAt: (id: number) => V2 | null }).filluxAt = (id) => {
  const f = fills.find((x) => x.id === id); if (!f || !f.d) return null;
  const n = f.d.match(/-?\d+\.?\d*/g)!.map(Number), xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
