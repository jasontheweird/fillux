import type { Projector } from "../src/core/iso";
import { add, rectRing, scale, type Plane, type Profile, type V2 } from "../src/model/geom";
import { planePoint, PX_PER_UNIT, screenToPlane, type Doc, type Shape } from "./model";
import { fontPicker } from "./font-picker";
import { maskIds } from "./clips";
import { byWeight, familiesOf, faceName, sameStyle } from "./font-faces";
import { caretOf, boxOnScreen, LINE, inBox, isText, onPlane, type Axes, type TextShape } from "./text-box";
import { outlinePlane } from "./taper";
import { byLetter, lettersOf, ringsOf, withLetters } from "./text-outlines";
import { contoursOf, fontSource, glyphProfiles, type FontFace, type TextInfo } from "./text";

/**
 * The Type tool (T), as in Illustrator: click to place a text and type; click a text with it to edit
 * it; a drag draws an area the words run on in (text-box.ts); Esc, Cmd+Enter or a click elsewhere ends. The Type box sets the font (one the user already has: Figma's list in
 * the plugin, the computer's in a browser) and the size in px. A text is a flat shape until it is given thickness, so
 * fill, Cmd + drag, rotate, Taper and Place in Figma work on it as on any shape.
 */
export type TypeHost = {
  doc: () => Doc; setDoc: (d: Doc) => void; snapshot: () => void; settle: () => void; render: () => void; say: (m: string) => void;
  plane: () => Plane; P: () => Projector; select: (ids: Set<number>) => void; fill: () => string;
};
export { isText, type TextShape } from "./text-box";

const DEFAULT_PX = 48, DRAG_PX = 5;
const px = (v: number) => Math.round(v * 100) / 100;
const PLACEHOLDER: Profile = { outer: rectRing(0, 0, 0.01, 0.01), holes: [] };

/** Glyph shapes (plane units, y up) laid on the text's plane by its axes. */
export const onAxes = (gs: Profile[], [a, b]: Axes = [1, 1]): Profile[] =>
  gs.map((g) => ({ outer: g.outer.map(([x, y]) => [x * a, y * b] as V2), holes: g.holes.map((h) => h.map(([x, y]) => [x * a, y * b] as V2)) }));
/** The text shape with its new words, font or size and the glyphs for them. */
export function withGlyphs(s: TextShape, text: TextShape["text"], glyphs: Profile[]): TextShape {
  return { ...s, text, glyphs, profile: glyphs[0] ?? PLACEHOLDER };
}

export function typeTool(host: TypeHost) {
  let editing: number | null = null, font = "", size = DEFAULT_PX, listing: Promise<FontFace[]> | null = null, faces: FontFace[] = [];
  const bar = document.getElementById("typebar"), fontIn = document.getElementById("typefont") as HTMLInputElement | null;
  const weightIn = document.getElementById("typeweight") as HTMLSelectElement | null;
  const sizeIn = document.getElementById("typesize") as HTMLInputElement | null;

  /** The fonts, asked of the font source once (every caller waits for the same answer). */
  const listFonts = () => (listing ??= fontSource().list().then((all) => {
    faces = all; picker?.set(familiesOf(all));
    if (!font && all.length) font = faceName(all.find((f) => /^Inter Regular$/i.test(faceName(f))) ?? all[0]);
    showFont();
    if (!all.length) listing = null;                                            // access may be given later: T asks again
    if (!all.length) host.say("Type: no fonts to use here. In a browser this needs Chrome's access to the computer's fonts.");
    return all;
  }));
  /** The Font and Weight boxes show the font in use; Weight offers what that typeface has, light to heavy. */
  function showFont() {
    const face = faces.find((f) => faceName(f) === font);
    if (fontIn && document.activeElement !== fontIn) fontIn.value = face?.family ?? font;
    if (!weightIn) return;
    const styles = face ? byWeight(faces.filter((f) => f.family === face.family).map((f) => f.style)) : [];
    weightIn.replaceChildren(...styles.map((v) => Object.assign(document.createElement("option"), { value: v, textContent: v })));
    weightIn.value = face?.style ?? ""; weightIn.disabled = styles.length < 2;
  }
  function useFace(f: FontFace) {
    font = faceName(f); showFont();
    if (editing !== null) { host.snapshot(); void update({ font }); }
  }
  const asked = new Map<number, number>();                                      // the latest layout asked for, text by text
  let epoch = 0;                                                                // another document, or an undone one: answers still on their way are for the old one
  let press: { p: V2; now: V2; plane: Plane; at: V2; axes: Axes } | null = null;
  const textOf = (id: number) => host.doc().shapes.find((s) => s.id === id);
  const current = () => (editing === null ? undefined : host.doc().shapes.find((s) => s.id === editing));
  /** Set a text again (words, font, size or area): the outlines come from the font source, the latest request wins. */
  async function layout(id: number, t: Partial<TextInfo> = {}) {
    const s = textOf(id), then = epoch;
    if (!isText(s)) return;
    const text = { ...s.text, ...t };
    if (!text.font) return;                                                     // the font list is still on its way: laid out when it comes (begin)
    const ticket = (asked.get(id) ?? 0) + 1;
    asked.set(id, ticket);
    const res = await fontSource().outline(text.font, text.content, text.size, text.area?.w);
    if (ticket !== asked.get(id) || then !== epoch) return;
    if ("error" in res) { host.say(res.error); return; }
    const now = textOf(id);
    if (!isText(now)) return;
    const as = { ...now.text, ...t };                                           // its stretch may have changed meanwhile
    if (as.size !== text.size) return layout(id, t);                            // so may its size: again
    const glyphs = onAxes(glyphProfiles(contoursOf(res), PX_PER_UNIT), [(as.axes?.[0] ?? 1) * (as.stretch ?? 1), as.axes?.[1] ?? 1]);
    const next = withGlyphs(now, { ...as, box: { w: res.w, h: res.h } }, glyphs);
    host.setDoc({ ...host.doc(), shapes: host.doc().shapes.map((q) => (q.id === id ? next : q)) });
    host.render(); if (id === editing) say(next.text);
  }
  const update = (t: Partial<TextInfo>) => (editing === null ? Promise.resolve() : layout(editing, t));
  const say = (t: TextInfo) => host.say(`Typing in ${t.font}, ${px(t.size)}px: “${t.content}|”. Esc or a click outside to finish.`);

  const picker = fontIn && fontPicker(fontIn, (family) => {
    const now = faces.find((f) => faceName(f) === font)?.style ?? "Regular", style = sameStyle(faces.filter((f) => f.family === family).map((f) => f.style), now);
    if (style !== undefined) useFace({ family, style });
  });
  weightIn?.addEventListener("change", () => {
    const family = faces.find((f) => faceName(f) === font)?.family;
    if (family) useFace({ family, style: weightIn.value });
    weightIn.blur();                                                          // typing goes on into the text
  });
  sizeIn?.addEventListener("change", () => {
    const v = Number(sizeIn.value);
    if (!(v > 0)) { sizeIn.value = String(size); return; }
    size = v; if (editing !== null) { host.snapshot(); void update({ size }); }
  });
  if (sizeIn) sizeIn.value = String(size);
  if (bar) movable(bar);

  /** The document without texts nobody typed anything in; the id of one just begun goes back with it. */
  function withoutEmpty(d: Doc): Doc {
    const gone = d.shapes.filter((q) => isText(q) && !q.text.content.trim()).map((q) => q.id);
    return gone.length ? { ...d, shapes: d.shapes.filter((q) => !gone.includes(q.id)), nextId: gone.includes(d.nextId - 1) ? d.nextId - 1 : d.nextId } : d;
  }
  function finish() {
    const s = current();
    editing = null;
    host.setDoc(withoutEmpty(host.doc()));
    if (isText(s)) host.say(s.text.content.trim() ? `Text “${s.text.content}” done. Click it with the Type tool (T) to edit it again.` : "Empty text removed");
    host.settle();                                                              // nothing typed: no undo step, and Redo still works
    host.render();
  }
  function edit(s: TextShape) {
    editing = s.id; font = s.text.font; size = s.text.size;
    showFont(); if (sizeIn) sizeIn.value = String(px(size));
    host.snapshot(); host.select(new Set([s.id])); say(s.text); host.render();
    if (!s.text.box) void layout(s.id);                                         // kept before boxes were: measured now
  }
  /** A new text, typed into at once: while the font list is on its way the letters wait for it. */
  function begin(plane: Plane, axes: Axes, area?: { w: number; h: number }) {
    host.snapshot();
    const d = host.doc(), id = d.nextId, then = epoch;
    const s: TextShape = { id, kind: "profile", profile: PLACEHOLDER, plane, thickness: 0, radius: 0, fill: host.fill(), glyphs: [], text: { content: "", font, size, axes, box: { w: 0, h: size * LINE }, ...(area ? { area } : {}) }, name: "Text" };
    host.setDoc({ ...d, shapes: [...d.shapes, s], nextId: id + 1 });
    editing = id; host.select(new Set([id])); say(s.text); host.render();
    void listFonts().then((all) => {
      if (then !== epoch || all.some((f) => faceName(f) === s.text.font)) return;
      if (!all.length) { host.setDoc({ ...host.doc(), shapes: host.doc().shapes.filter((q) => q.id !== id) }); if (editing === id) editing = null; host.render(); return; }
      if (!all.some((f) => faceName(f) === font)) { font = faceName(all[0]); showFont(); }
      void layout(id, { font });
    });
  }
  return {
    show(on: boolean) { if (bar) bar.hidden = !on; if (on) void listFonts(); },
    editing: () => editing,
    /** A press given up (Esc, another tool, the window left). */
    cancel() { press = null; },
    /** The document was replaced or undone: nothing is being typed, and answers for the old one are dropped. */
    reset() { press = null; editing = null; epoch++; host.setDoc(withoutEmpty(host.doc())); },
    finish,
    /** Starts typing into a text (a click with the Type tool, a double-click with V). */
    edit,
    layout,
    /** A press with the Type tool: edit the text under it, or begin a new one there (a click, or an area dragged out). */
    down(p: V2, hit: Shape | null) {
      if (editing !== null) finish();
      if (isText(hit)) { edit(hit); return; }
      const pl = host.plane(), P = host.P(), at = screenToPlane(P, pl, ...p);
      if (!at) { host.say("Type: this view sees the drawing plane edge-on; turn the view to place text"); return; }
      const o = P(...pl.o), pu = P(...add(pl.o, pl.u)), pv = P(...add(pl.o, pl.v));
      press = { p, now: p, plane: pl, at, axes: [pu[0] - o[0] >= 0 ? 1 : -1, pv[1] - o[1] <= 0 ? 1 : -1] };
    },
    move(p: V2): boolean { if (!press) return false; press = { ...press, now: p }; host.render(); return true; },
    up(): boolean {
      if (!press) return false;
      const { p, now, plane: pl, at, axes } = press, to = Math.hypot(now[0] - p[0], now[1] - p[1]) < DRAG_PX ? null : screenToPlane(host.P(), pl, ...now);
      press = null;
      // an area: from its corner nearest the start of a line, whichever way it was dragged
      const x = to ? (axes[0] > 0 ? Math.min : Math.max)(at[0], to[0]) : at[0], y = to ? (axes[1] > 0 ? Math.max : Math.min)(at[1], to[1]) : at[1];
      const area = to ? { w: Math.max(1, Math.abs(to[0] - at[0]) * PX_PER_UNIT), h: Math.max(1, Math.abs(to[1] - at[1]) * PX_PER_UNIT) } : undefined;
      begin({ ...pl, o: add(add(pl.o, scale(pl.u, x)), scale(pl.v, y)) }, axes, area);
      return true;
    },
    /** What is drawn over the canvas: the box of the text being typed and its typing mark, or the area being dragged out. */
    draw(el: (tag: "path", attrs: Record<string, string | number>) => void) {
      const P = host.P(), line = (pts: V2[], closed = true) => "M" + pts.map((q) => q.join(" ")).join("L") + (closed ? "Z" : "");
      if (press && Math.hypot(press.now[0] - press.p[0], press.now[1] - press.p[1]) >= DRAG_PX) {
        const a = press.at, b = screenToPlane(P, press.plane, ...press.now), pl = press.plane;
        if (b) el("path", { d: line(([a, [b[0], a[1]], b, [a[0], b[1]]] as V2[]).map((q) => P(...planePoint(pl, q)).slice(0, 2) as V2)), class: "bbox" });
      }
      const s = current();
      if (!isText(s)) return;
      el("path", { d: line(boxOnScreen(s, P)), class: "bbox" });
      el("path", { d: line(caretOf(s).map((q) => P(...planePoint(outlinePlane(s), onPlane(s.text, q))).slice(0, 2) as V2), false), class: "caret" });
    },
    /** A text whose box holds this screen point (the gaps between its letters count); the upper one wins. */
    at: (p: V2): TextShape | null => [...host.doc().shapes].reverse().find((s): s is TextShape => isText(s) && !s.hidden && !s.locked && !maskIds(host.doc()).has(s.id) && inBox(s, host.P(), p)) ?? null,
    /** Create Outlines: these texts become shapes, one object per letter (text-outlines.ts). */
    async outlines(ids: Iterable<number>) {
      if (editing !== null) finish();
      const texts = [...ids].map(textOf).filter(isText);
      if (!texts.length) { host.say("Create Outlines: select a text first."); return; }
      if (texts.some((s) => s.repeats?.length || s.repeat)) { host.say("Create Outlines: expand the repeat first (Repeat box)."); return; }
      const made: Array<{ s: TextShape; letters: ReturnType<typeof byLetter> }> = [];
      for (const s of texts) {
        const t = s.text, ask = (c: string, wrap?: number) => fontSource().outline(t.font, c, t.size, wrap), whole = await ask(t.content, t.area?.w);
        if ("error" in whole) { host.say(whole.error); return; }
        const alone = new Map(await Promise.all([...new Set(lettersOf(t.content))].map(async (c) => { const o = await ask(c); return [c, "error" in o ? [] : ringsOf(o)] as const; })));
        made.push({ s, letters: byLetter(ringsOf(whole), t.content, t.size, alone) });
      }
      const ready = made.filter(({ s, letters }) => letters.length && textOf(s.id) === s);       // a text changed meanwhile is left as it is
      if (!ready.length) { host.say("Create Outlines: there are no letters to outline."); return; }
      host.snapshot();
      const all: number[] = [];
      for (const { s, letters } of ready) { const r = withLetters(host.doc(), s, letters); host.setDoc(r.doc); all.push(...r.ids); }
      host.select(new Set(all));
      host.say("Outlines made: click away, then V moves a letter and A edits its points. Cmd+Z brings the text back.");
      host.render();
    },
    /** Keys while typing; true when the key was used. */
    key(e: KeyboardEvent): boolean {
      const s = current();
      if (!isText(s)) { editing = null; return false; }
      if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); finish(); return true; }
      if (e.metaKey || e.ctrlKey) return false;                                 // Cmd+Z and the rest still work
      const content = s.text.content;
      let next: string | null = null;
      if (e.key === "Backspace") next = content.slice(0, -1);
      else if (e.key === "Enter") next = content + "\n";
      else if (e.key.length === 1) next = content + e.key;
      if (next === null) return e.key.startsWith("Arrow") || e.key === "Tab";
      e.preventDefault();
      // the shape holds the words at once (the outlines follow), so fast typing never loses a key
      host.setDoc({ ...host.doc(), shapes: host.doc().shapes.map((q) => (q.id === s.id ? { ...s, text: { ...s.text, content: next! } } : q)) });
      void update({ content: next });
      return true;
    },
  };
}

/* ---------- the Type box can be dragged anywhere by its grip; its place is kept for next time ---------- */
const POS_KEY = "fi-typebar-pos";
function movable(bar: HTMLElement) {
  const grip = bar.querySelector<HTMLElement>(".tb-grip");
  const place = (x: number, y: number) => {
    const w = bar.offsetWidth || 300, h = bar.offsetHeight || 40;
    const left = Math.min(Math.max(0, x), window.innerWidth - w), top = Math.min(Math.max(0, y), window.innerHeight - h);
    Object.assign(bar.style, { left: `${left}px`, top: `${top}px`, transform: "none" });
    return [left, top];
  };
  try { const p = JSON.parse(localStorage.getItem(POS_KEY) ?? "null") as [number, number] | null; if (p) place(p[0], p[1]); } catch { /* no place kept: the default */ }
  grip?.addEventListener("pointerdown", (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const r = bar.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    bar.classList.add("moving");
    const move = (m: PointerEvent) => place(m.clientX - dx, m.clientY - dy);
    const up = (u: PointerEvent) => {
      const at = place(u.clientX - dx, u.clientY - dy);
      bar.classList.remove("moving"); grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up);
      try { localStorage.setItem(POS_KEY, JSON.stringify(at)); } catch { /* not kept: fine */ }
    };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up);
  });
}
