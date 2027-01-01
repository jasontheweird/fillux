import type { Camera, Projector } from "../src/core/iso";
import type { V2, V3 } from "../src/model/geom";
import { boundsOf, unionOf } from "./align";
import type { Doc, Shape } from "./model";
import { AXIS_NAME, axisTurn, eulerOf, eulerTurn, IDENTITY, middleOf, ringAt, ringRadius, rotateShapeBy, shownRings, snapped, thenTurn, trackballTurn, turnAngle, turnRing, type Axis, type Turn3 } from "./rotate";
import { towardView } from "./screen-handles";

/**
 * Rotate (rotate.ts), as in Blender or Spline. R or the toolbar's rotate button shows three rings round the selected
 * shapes and the Rotate box at the left (R again, Esc, another tool, or nothing selected: gone). The ring under the
 * pointer lights up and the cursor takes its colour; drag it to turn about that axis (Cmd/Ctrl: 15° steps; X, Y or Z
 * while dragging: that axis instead). Shift + drag anywhere: the trackball, a free turn every way at once.
 *
 * Every way of turning works on one turn of the selection from where it stood when rotating began (or when it was last
 * changed some other way): the box shows that turn as X, Y, Z angles (about X, then Y, then Z) and typing or sliding
 * them sets it, so rings, trackball, numbers and sliders always agree.
 */
export type RotateHost = {
  doc: () => Doc;
  setDoc: (d: Doc) => void;
  selected: () => ReadonlySet<number>;
  snapshot: () => void;
  render: () => void;
  say: (m: string) => void;
  /** Before rotating begins (the Selection tool, where the rings live). */
  prepare: () => void;
  /** True where a press inside the rings (on the object) turns it freely without Shift. */
  freeInside?: () => boolean;
};
type El = (tag: "path" | "text", attrs: Record<string, string | number>) => Element;
type Base = { shapes: Map<number, Shape>; pivot: V3; r: number };
type Drag = { kind: "ring"; axis: Axis; start: Turn3; angle: number; snap: boolean; last: V2 } | { kind: "ball"; last: V2 };

const HINT = "Rotate: drag a ring to turn about its axis · Shift + drag: turn freely · Cmd: 15° steps · R or Esc: done";
const HINT_INSIDE = "Rotate: drag on the object to turn it (left/right, up/down) · the outer ring spins it flat · R or Esc: done";
const deg = (r: number) => (r * 180) / Math.PI, rad = (d: number) => (d * Math.PI) / 180;

export function rotateUi(host: RotateHost) {
  let on = false, hovered: Axis | null = null, drag: Drag | null = null;
  // the selection as it stood, the turn it has had since, and the shapes this wrote (anything else changed them: begin again)
  let base: Base | null = null, turnNow: Turn3 = IDENTITY, written = new Map<number, Shape>();

  const picked = () => host.doc().shapes.filter((s) => host.selected().has(s.id) && !s.locked);
  const current = (): Base | null => {
    const shapes = picked();
    if (!on || !shapes.length) { base = null; return null; }
    const same = base && shapes.length === base.shapes.size && shapes.every((s) => written.get(s.id) === s);
    if (!same) {
      const box = unionOf(shapes.map(boundsOf));
      base = { shapes: new Map(shapes.map((s) => [s.id, s])), pivot: middleOf(box), r: ringRadius(box) };
      turnNow = IDENTITY; written = new Map(base.shapes);
    }
    return base;
  };
  const write = (m: Turn3) => {
    const b = current();
    if (!b) return;
    turnNow = m;
    const shapes = host.doc().shapes.map((s) => { const f = b.shapes.get(s.id); return f ? rotateShapeBy(f, m, b.pivot) : s; });
    written = new Map(shapes.filter((s) => b.shapes.has(s.id)).map((s) => [s.id, s]));
    host.setDoc({ ...host.doc(), shapes });
    host.render();
  };
  const cursor = (c: Axis | "free" | null) => {
    AXIS_NAME.forEach((n, i) => document.body.classList.toggle("rot-" + n.toLowerCase(), c === i));
    document.body.classList.toggle("rot-free", c === "free");
  };

  /* ---------- the Rotate box: a number and a slider per axis ---------- */
  const box = document.getElementById("rotatepanel")!, button = document.getElementById("rotatetool") as HTMLButtonElement;
  const fields = AXIS_NAME.map((n) => ({ num: box.querySelector(`[data-rot-num="${n}"]`) as HTMLInputElement, slide: box.querySelector(`[data-rot-slide="${n}"]`) as HTMLInputElement }));
  let editing = false;                                                   // one undo step per typing or sliding
  const fromFields = (changed: number, value: number) => {
    if (!Number.isFinite(value) || !current()) return;
    if (!editing) { host.snapshot(); editing = true; }
    const angles = eulerOf(turnNow).map(deg) as V3;
    angles[changed] = Math.max(-180, Math.min(180, value));
    write(eulerTurn(angles.map(rad) as V3));
  };
  fields.forEach((f, i) => {
    f.num.addEventListener("input", () => fromFields(i, parseFloat(f.num.value)));
    f.slide.addEventListener("input", () => fromFields(i, parseFloat(f.slide.value)));
    for (const el of [f.num, f.slide]) el.addEventListener("change", () => { editing = false; });
  });
  box.querySelector("[data-rot-reset]")!.addEventListener("click", () => { if (!current()) return; host.snapshot(); write(IDENTITY); });
  const sync = () => {
    const showing = on && current() !== null;
    box.classList.toggle("on", showing); button.setAttribute("aria-pressed", String(on));
    if (!showing) return;
    const angles = eulerOf(turnNow).map(deg);
    fields.forEach((f, i) => {
      const v = Math.round(angles[i] * 10) / 10 || 0;
      if (document.activeElement !== f.num) f.num.value = String(v);
      if (document.activeElement !== f.slide) f.slide.value = String(v);
    });
  };

  /** R or the toolbar button: rotating on or off. */
  const toggle = () => {
    if (on) { clear(); host.render(); return; }
    if (!picked().length) { host.say("Select shapes to rotate first."); return; }
    host.prepare();
    on = true; host.say(host.freeInside?.() ? HINT_INSIDE : HINT); host.render();
  };
  button.addEventListener("click", () => { button.blur(); toggle(); });
  // the disc inside the rings, on screen: a press there turns freely when freeInside is on
  const disc = (P: Projector, b: Base) => { const o = P(...b.pivot), r = Math.max(...turnRing(P, 1, b.pivot, b.r).map((q) => Math.hypot(q[0] - o[0], q[1] - o[1]))); return { o, r }; };
  const inside = (P: Projector, b: Base, p: V2) => { if (!host.freeInside?.()) return false; const d = disc(P, b); return Math.hypot(p[0] - d.o[0], p[1] - d.o[1]) < d.r * 0.9; };
  let overDisc = false;
  /** The pointer moved with nothing dragged: true when what it is over changed (the canvas redraws). */
  const hover = (p: V2, P: Projector, shift: boolean): boolean => {
    const b = current(), a = b && !shift ? ringAt(P, b.pivot, b.r, p) : null, inDisc = !!b && a === null && inside(P, b, p);
    const changed = a !== hovered || inDisc !== overDisc;
    hovered = a; overDisc = inDisc; cursor(b && (shift || inDisc) ? "free" : a);
    return changed;
  };
  /** A press: on a ring, that axis; with Shift, anywhere, the trackball. */
  const hit = (p: V2, P: Projector, shift: boolean): boolean => {
    const b = current();
    if (!b) return false;
    if (shift) { host.snapshot(); drag = { kind: "ball", last: p }; cursor("free"); return true; }
    const a = ringAt(P, b.pivot, b.r, p);
    if (a === null && inside(P, b, p)) { host.snapshot(); drag = { kind: "ball", last: p }; cursor("free"); return true; }
    if (a === null) return false;
    host.snapshot();
    drag = { kind: "ring", axis: a, start: turnNow, angle: 0, snap: false, last: p };
    hovered = a; cursor(a);
    return true;
  };
  const ringTurn = (d: Extract<Drag, { kind: "ring" }>) => thenTurn(d.start, axisTurn(AXIS_E[d.axis], snapped(d.angle, d.snap)));
  // a ring's angle grows a step at a time, so a drag can go past half a turn; the trackball adds each step's turn
  const dragTo = (p: V2, P: Projector, C: Camera, snap: boolean) => {
    const b = current();
    if (!drag || !b) return;
    if (drag.kind === "ball") { const step = trackballTurn(P, towardView(C), b.pivot, drag.last, p); drag.last = p; write(thenTurn(turnNow, step)); host.say("Rotate freely (trackball)"); return; }
    drag.angle += turnAngle(P, drag.axis, b.pivot, drag.last, p); drag.snap = snap; drag.last = p;
    write(ringTurn(drag));
    host.say(`Rotate ${AXIS_NAME[drag.axis]} ${Math.round(deg(snapped(drag.angle, drag.snap)))}°`);
  };
  /** X, Y or Z while dragging a ring: the same drag, about that axis instead. */
  const key = (k: string): boolean => {
    const a = AXIS_NAME.indexOf(k.toUpperCase() as "X" | "Y" | "Z");
    if (!drag || drag.kind !== "ring" || a < 0) return false;
    drag.axis = a as Axis; hovered = drag.axis; cursor(drag.axis);
    write(ringTurn(drag));
    return true;
  };
  const release = () => { drag = null; cursor(hovered); };

  /** The rings (the one under the pointer lit); while dragging a ring, only that one, with its arm and angle. */
  const draw = (P: Projector, el: El) => {
    const b = current();
    if (on && !b) clear();
    sync();
    if (!b) return;
    if (drag?.kind === "ball") {
      const o = P(...b.pivot);
      el("path", { d: `M${o[0]} ${o[1]}L${drag.last[0]} ${drag.last[1]}`, class: "rotarm free" });
      return;
    }
    if (host.freeInside?.()) { const d = disc(P, b); el("path", { d: `M${d.o[0] - d.r * 0.9} ${d.o[1]}a${d.r * 0.9} ${d.r * 0.9} 0 1 0 ${d.r * 1.8} 0a${d.r * 0.9} ${d.r * 0.9} 0 1 0 ${-d.r * 1.8} 0`, class: "rotdisc" + (overDisc ? " on" : "") }); }
    const axes = drag ? [drag.axis] : shownRings(P, b.pivot);
    for (const a of axes) {
      const ring = turnRing(P, a, b.pivot, b.r), name = AXIS_NAME[a].toLowerCase();
      el("path", { d: "M" + ring.map((q) => q.join(" ")).join("L"), class: "rotring " + name + (a === hovered || drag ? " on" : "") });
    }
    if (drag) {
      const o = P(...b.pivot), name = AXIS_NAME[drag.axis].toLowerCase();
      el("path", { d: `M${o[0]} ${o[1]}L${drag.last[0]} ${drag.last[1]}`, class: "rotarm " + name });
      el("text", { x: drag.last[0] + 14, y: drag.last[1] - 10, class: "rotlabel " + name }).textContent = `${AXIS_NAME[drag.axis]} ${Math.round(deg(snapped(drag.angle, drag.snap)))}°`;
    }
  };
  function clear() { on = false; hovered = null; drag = null; base = null; cursor(null); sync(); }
  return { toggle, hover, hit, dragTo, key, release, draw, clear, isOn: () => on, active: () => hovered !== null };
}
const AXIS_E: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
