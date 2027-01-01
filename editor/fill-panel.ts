import { type V3 } from "../src/model/geom";
import { TOKENS, cleanFill } from "../src/scene/fill-paint";
import { DEFAULT_STROKE, PX_PER_UNIT, isLine, type Doc, type FaceFill, type Shape, type ViewName } from "./model";
import { STROKE_MAX, STROKE_MIN, withStrokeWidth } from "./path-shape";
import { FIXED_COLORS, addSaved, loadSaved, removeSaved, storeSaved } from "./saved-colors";
import { colorPicker } from "./color-picker";
import { gradientPanel } from "./gradient-panel";
import { patternPanel } from "./pattern-panel";
import { patternCss, type Pattern } from "../src/scene/pattern";
import { gradientCss, type Gradient } from "../src/scene/gradient";

/**
 * The Fill box: the selected shapes' colour — black, white, the colours saved with "+", or any colour from the
 * picker (color-picker.ts: square + hue strip, Hex / HSB / RGB, eyedropper, as in Illustrator). The Depth and Sweep
 * controls were taken out of the builder; a document's own look (src/model/fill.ts) still renders.
 * Fill and Stroke as in Illustrator: two overlapping swatches pick which one the picker and the colour
 * swatches set; ⇄ swaps them, ∅ takes the stroke off, and the width is in px as Figma gets it. An open Pen path is its
 * stroke alone; a solid's stroke is an outline around each side seen. With one side of a solid picked, the fill, solid,
 * gradient or pattern, is that side's own, and ∅ gives it back to the object.
 */
export type FillHost = {
  doc: () => Doc;
  setDoc: (d: Doc) => void;
  selected: () => ReadonlySet<number>;
  snapshot: () => void;
  render: () => void;
  setView: (v: ViewName) => void;
  say: (m: string) => void;
  /** The face picked with a face click, if any: a colour then goes to that face alone. */
  /** True when a shape's pattern or spray was drawn larger than asked, its marks being too many. */
  crowded?: (ids: ReadonlySet<number>) => boolean;
  face?: () => { id: number; n: V3; part?: string; same: (f: { n: V3; part?: string }) => boolean } | null;
};

const NAMES: Record<string, string> = Object.fromEntries(Object.entries(TOKENS).map(([k, v]) => [v, k]));
const nameOf = (hex: string) => NAMES[hex] ?? hex;
const storage = () => (typeof localStorage === "undefined" ? undefined : localStorage);

const sideOf = (f: { n: V3; part?: string }) => ({ n: f.n, ...(f.part ? { part: f.part } : {}) });
/** Shapes that can carry a stroke or an outline: all but the Line tool's lines (Stroke button). */
const strokable = (s: Shape) => !isLine(s);
const isOpenPath = (s: Shape) => s.kind === "profile" && !!s.path && !s.path.outer.closed;
const pxOf = (units: number) => Math.round(units * PX_PER_UNIT * 10) / 10;

export function fillPanel(host: FillHost) {
  const box = document.getElementById("fillpanel")!;
  const swatches = box.querySelector<HTMLElement>(".swatches")!;
  const picker = colorPicker(box.querySelector<HTMLElement>("#fillpick")!, { canvas: document.getElementById("view")!, say: host.say });
  const save = box.querySelector<HTMLButtonElement>("#fillsave")!;
  const fsFill = box.querySelector<HTMLButtonElement>(".fs-fill")!, fsStroke = box.querySelector<HTMLButtonElement>(".fs-stroke")!;
  const widthIn = box.querySelector<HTMLInputElement>("#strokewidth")!;
  /** What the picker and the colour swatches set: the fill or the stroke. */
  let target: "fill" | "stroke" = "fill";
  const setTarget = (t: "fill" | "stroke") => { target = t; fsFill.setAttribute("aria-pressed", String(t === "fill")); fsStroke.setAttribute("aria-pressed", String(t === "stroke")); sync(true); };
  fsFill.addEventListener("click", () => setTarget("fill"));
  fsStroke.addEventListener("click", () => setTarget("stroke"));
  box.querySelector<HTMLButtonElement>(".fs-swap")!.addEventListener("click", swap);
  box.querySelector<HTMLButtonElement>(".fs-none")!.addEventListener("click", () => { if (target === "fill" && host.face?.()) clearFace(); else noStroke(); });
  widthIn.addEventListener("change", () => setWidth(Number(widthIn.value)));
  const grad = gradientPanel(box, { apply: (g, undoable) => setGradient(g, undoable), picked: (hex) => { picker.value = hex; } });
  const patt = patternPanel(box, { apply: setPattern, picked: () => sync(true), say: host.say, ground: (hex) => setFill(hex, false) });
  // Solid, Gradient or Pattern
  const modes = Array.from(box.querySelectorAll<HTMLButtonElement>(".fmode button"));
  modes.forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.mode === "gradient") grad.start(); else if (b.dataset.mode === "pattern") patt.start(plainFill()); else clearPaint();
  }));
  let saved = loadSaved(storage());

  function swatch(hex: string, removable: boolean) {
    const b = document.createElement("button");
    b.dataset.fill = hex;
    b.title = removable ? `${hex}: click to fill, right-click to remove` : `${nameOf(hex)} ${hex}`;
    b.setAttribute("aria-label", `Fill ${nameOf(hex)}`);
    b.style.background = hex;
    b.addEventListener("click", () => setColour(hex));
    if (removable) b.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      saved = removeSaved(saved, hex);
      storeSaved(storage(), saved);
      drawSwatches();
    });
    return b;
  }
  function drawSwatches() {
    swatches.replaceChildren(...FIXED_COLORS.map((h) => swatch(h, false)), ...saved.map((h) => swatch(h, true)));
    sync();
  }

  // the picker colours live while it is open; one undo step per opening
  let picking = false;
  picker.addEventListener("input", () => { setColour(cleanFill(picker.value), !picking); picking = true; });
  picker.addEventListener("change", () => { picking = false; });
  save.addEventListener("click", () => {
    const hex = cleanFill(picker.value);
    if (saved.includes(hex) || (FIXED_COLORS as readonly string[]).includes(hex)) { host.say(`${hex} is already in the colours.`); return; }
    saved = addSaved(saved, hex);
    storeSaved(storage(), saved);
    drawSwatches();
    host.say(`${hex} saved. Right-click a saved colour to remove it.`);
  });

  let current: string = TOKENS.orange;    // the colour new pen paths get: the last one picked
  function setFill(hex: string, undoable = true) {
    current = hex;
    const ids = host.selected();
    if (!ids.size) { host.say(`New paths will be ${nameOf(hex)}. Select shapes to recolour them.`); return; }
    if (undoable) host.snapshot();
    const d = host.doc();
    const face = host.face?.();
    if (face) {   // one face: its own colour, the shape's other faces keep theirs
      const marks = patt.shown();                                              // a pattern shown stays: this is its background
      setFace({ ...sideOf(face), fill: hex, ...(marks ? { pattern: marks } : {}) });
      host.say(`This side is ${nameOf(hex)} now. ∅ gives it back to the object; Esc or click away to colour the whole object again.`);
      return;
    }
    // an open path is its stroke: its fill and line are one colour; a closed shape's stroke keeps its own colour
    host.setDoc({ ...d, shapes: d.shapes.map((s) => (!ids.has(s.id) ? s : s.kind === "profile" && s.stroke && isOpenPath(s) ? { ...s, fill: hex, stroke: { ...s.stroke, fill: hex } } : { ...s, fill: hex })) });
    host.render();
  }

  /** The picked side's own colour or gradient (null: none, it goes with the object again). */
  function setFace(own: FaceFill | null) {
    const face = host.face?.();
    if (!face) return;
    const d = host.doc();
    host.setDoc({ ...d, shapes: d.shapes.map((s) => {
      if (s.id !== face.id) return s;
      const { faceFills, ...rest } = s, list = [...(faceFills ?? []).filter((f) => !face.same(f)), ...(own ? [own] : [])];
      return (list.length ? { ...rest, faceFills: list } : rest) as Shape;
    }) });
    host.render();
  }
  const faceOwn = (): FaceFill | null => { const f = host.face?.(); return (f && host.doc().shapes.find((s) => s.id === f.id)?.faceFills?.find((o) => f.same(o))) || null; };
  function clearFace() {
    if (!faceOwn()) { host.say("This side has no colour of its own."); return; }
    host.snapshot(); setFace(null); host.say("This side goes with the object again.");
  }

  const setColour = (hex: string, undoable = true) => {
    if (target === "stroke") { setStroke(hex, undoable); return; }
    if (grad.colour(hex, undoable)) return;   // a gradient shown: the picked stop takes the colour
    if (patt.colour(hex, undoable)) return;   // a pattern shown: its marks, or, with Background picked, the fill under them
    setFill(hex, undoable);
  };

  /** Shapes that can take a gradient or a pattern: everything but open paths (they are their stroke). */
  function gradientTargets(): Set<number> | null {
    const ids = host.selected();
    if (!ids.size) { host.say("Select shapes to give them a gradient or a pattern."); return null; }
    const got = host.doc().shapes.filter((s) => ids.has(s.id) && !isOpenPath(s));
    if (!got.length) { host.say("An open path is its stroke: gradients and patterns fill closed shapes and solids."); return null; }
    return new Set(got.map((s) => s.id));
  }
  const unpainted = (s: Shape): Shape => { const { gradient: _g, pattern: _p, ...rest } = s; return rest as Shape; };
  /** The plain colour of what is picked: the side's own, else its shape's. */
  const plainFill = (): string | null => { const own = host.face?.() ? faceOwn() : null, ids = host.selected(), s = host.doc().shapes.find((q) => ids.has(q.id) && !isOpenPath(q)); return own ? own.fill : s ? cleanFill(s.fill) : null; };
  let whole = false;                                                           // an edit on the canvas bar of a side that goes with its object: the object's
  function setGradient(g: Gradient, undoable: boolean) {
    const face = host.face?.();
    if (face && !(whole && !faceOwn())) { if (undoable) host.snapshot(); setFace({ ...sideOf(face), fill: g.stops[0].color, gradient: g }); if (g.grain) sayCrowded(new Set([face.id])); return; }
    const ids = gradientTargets();
    if (!ids) return;
    if (undoable) host.snapshot();
    const d = host.doc();
    host.setDoc({ ...d, shapes: d.shapes.map((s) => (ids.has(s.id) ? { ...unpainted(s), gradient: g } : s)) });
    host.render();
    if (g.grain) sayCrowded(ids);
  }
  const sayCrowded = (ids: ReadonlySet<number>) => { if (host.crowded?.(ids)) host.say("That many marks would be too heavy for Figma, so they are drawn larger here. Raise the size, or use a smaller shape."); };
  function setPattern(p: Pattern, undoable: boolean) {
    const face = host.face?.(), ids = face ? new Set([face.id]) : gradientTargets();
    if (!ids) return;
    if (undoable) host.snapshot();
    if (face) setFace({ ...sideOf(face), fill: plainFill() ?? TOKENS.orange, pattern: p });
    else { const d = host.doc(); host.setDoc({ ...d, shapes: d.shapes.map((s) => (ids.has(s.id) ? { ...unpainted(s), pattern: p } : s)) }); host.render(); }
    sayCrowded(ids);
  }
  /** Back to a solid fill. */
  function clearPaint() {
    const own = host.face?.() ? faceOwn() : null;
    const side = host.face?.();
    if (side && !own && patt.shown()) { host.snapshot(); setFace({ ...sideOf(side), fill: plainFill()! }); return; }
    if (side && !own && grad.shown()) { host.snapshot(); setFace({ ...sideOf(side), fill: grad.stopColour()! }); return; }   // this side alone goes solid
    if (side) { if (own?.gradient || own?.pattern) { host.snapshot(); const { gradient: _g, pattern: _p, ...solid } = own; setFace(solid); } return; }
    const ids = gradientTargets();
    if (!ids) return;
    host.snapshot();
    const d = host.doc();
    host.setDoc({ ...d, shapes: d.shapes.map((s) => (ids.has(s.id) ? unpainted(s) : s)) });
    host.render();
  }

  /** The selected shapes that can have a stroke, or a word on why there are none. */
  function strokeTargets(): Shape[] | null {
    const ids = host.selected();
    if (!ids.size) { host.say("Select a shape to give it a stroke."); return null; }
    const got = host.doc().shapes.filter((s) => ids.has(s.id) && strokable(s));
    if (!got.length) { host.say("A drawn line has its colour under the Stroke button."); return null; }
    return got;
  }
  function change(make: (s: Shape) => Shape, ids: Set<number>, undoable = true) {
    if (undoable) host.snapshot();
    const d = host.doc();
    host.setDoc({ ...d, shapes: d.shapes.map((s) => (ids.has(s.id) ? make(s) : s)) });
    host.render();
  }
  function setStroke(hex: string, undoable = true) {
    const got = strokeTargets();
    if (!got) return;
    change((s) => (isOpenPath(s) ? { ...s, fill: hex, stroke: { width: s.stroke?.width ?? DEFAULT_STROKE, fill: hex } }
      : { ...s, stroke: { width: s.stroke?.width ?? DEFAULT_STROKE, fill: hex } }), new Set(got.map((s) => s.id)), undoable);
  }
  function noStroke() {
    const got = strokeTargets();
    if (!got) return;
    const closed = got.filter((s) => !isOpenPath(s) && s.stroke);
    if (!closed.length) { host.say(got.some(isOpenPath) ? "An open path is its stroke; it cannot go without one." : "No stroke to take off."); return; }
    change((s) => { const { stroke: _s, ...rest } = s; return rest as Shape; }, new Set(closed.map((s) => s.id)));
  }
  function swap() {
    const got = strokeTargets()?.filter((s) => !isOpenPath(s) && s.stroke);
    if (!got?.length) { host.say("Swap works on a shape with a fill and a stroke."); return; }
    change((s) => ({ ...s, fill: s.stroke!.fill, stroke: { ...s.stroke!, fill: cleanFill(s.fill) } }), new Set(got.map((s) => s.id)));
  }
  function setWidth(px: number) {
    const got = strokeTargets()?.filter((s) => s.stroke);
    if (!got?.length || !Number.isFinite(px)) { sync(); return; }
    const units = Math.min(STROKE_MAX, Math.max(STROKE_MIN, px / PX_PER_UNIT));
    change((s) => (s.kind === "profile" ? withStrokeWidth(s, units) : { ...s, stroke: { ...s.stroke!, width: units } }), new Set(got.map((s) => s.id)));
  }



  /** Called on every render: the controls show the document and the selection. `force`: the picker follows even mid-pick. */
  function sync(force = false) {
    const d = host.doc(), ids = host.selected(), sel = d.shapes.filter((s) => ids.has(s.id));
    const fills = new Set(sel.filter((s) => !isOpenPath(s)).map((s) => cleanFill(s.fill)));
    const strokes = sel.filter((s) => !!s.stroke);
    const face = host.face?.(), own = face ? faceOwn() : null;                // one side picked: the box shows that side
    const strokeColours = new Set(strokes.map((s) => cleanFill(s.stroke!.fill)));
    const one = (set: Set<string>) => (set.size === 1 ? [...set][0] : null);
    const fillHex = own ? own.fill : one(fills), strokeHex = one(strokeColours);
    const fillGrad = face && own ? own.gradient : sel.find((s) => !isOpenPath(s) && s.gradient)?.gradient;
    const fillPatt = face && own ? own.pattern : sel.find((s) => !isOpenPath(s) && s.pattern)?.pattern;
    fsFill.style.background = fillGrad ? gradientCss(fillGrad) : fillPatt ? patternCss(fillPatt, fillHex ?? plainFill() ?? "#888888", 2.4) : fillHex ?? (fills.size ? "linear-gradient(135deg, #888 50%, #444 50%)" : "transparent");
    fsFill.classList.toggle("none", !fills.size && !!sel.length);
    fsStroke.style.borderColor = strokeHex ?? (strokes.length ? "#888" : "transparent");
    fsStroke.classList.toggle("none", !strokes.length);
    const widths = new Set(strokes.map((s) => pxOf(s.stroke!.width)));
    widthIn.disabled = !strokes.length;
    if (document.activeElement !== widthIn) widthIn.value = widths.size === 1 ? String([...widths][0]) : "";
    const shown = target === "stroke" ? strokeColours : new Set(own ? [own.fill] : sel.map((s) => cleanFill(s.fill)));
    swatches.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(shown.size === 1 && shown.has(b.dataset.fill!))));
    box.classList.toggle("empty", !ids.size);
    // Solid / Gradient / Pattern follows the selection (the fill only: a stroke is solid)
    const g = target !== "fill" ? null : fillGrad ?? null;   // a side with nothing of its own shows the object's
    grad.show(g);
    const p = target !== "fill" || g ? null : fillPatt ?? null;
    patt.show(p, p ? plainFill() : null);
    modes.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === (g ? "gradient" : p ? "pattern" : "solid"))));
    if (p && patt.markColour()) swatches.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.fill === p.color)));
    box.querySelector<HTMLElement>(".fmode")!.hidden = target !== "fill";
    const hex = target === "stroke" ? strokeHex : g ? grad.stopColour() : patt.markColour() ?? (own ? own.fill : one(new Set(sel.map((s) => cleanFill(s.fill)))));
    if (hex && (force || !picking)) picker.value = hex.toLowerCase();
  }
  drawSwatches();
  return { sync, fill: () => current,
    /** For the gradient's bar on the canvas (gradient-bar.ts): the stop picked, or null while the box is folded or shows no gradient. */
    gradientStop: () => (target === "fill" && !box.classList.contains("collapsed") && grad.shown() ? grad.pickedStop() : null),
    setGradient: (g: Gradient, undoable: boolean, stop?: number) => { whole = true; grad.set(g, undoable, stop); whole = false; },
    eyedropper: () => picker.eyedropper(), toggleTarget: () => setTarget(target === "fill" ? "stroke" : "fill"), swap };
}
