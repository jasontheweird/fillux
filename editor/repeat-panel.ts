import type { V3 } from "../src/model/geom";
import { boxesIcon, type Box } from "./align-icons";
import { MAX_COPIES, stagesOf, type Repeat, type RepeatMode } from "./repeat";

/**
 * The Repeat row in the Shapes box: four ways to repeat the one selected shape (a row along X, a
 * row along Y, a stack, a circle). Each button turns its repeat on or off, so they combine: X with Y is a grid, the
 * circle with an axis a spiral along it (its count is the copies to a turn). Each repeat gets a line of numbers to type
 * (count, and gap or radius). Expand and Remove act on all of them. ↑ / ↓ on the canvas change the count of the
 * last one; each has its spacing handle (editor.ts).
 */
export type RepeatHost = {
  current: () => { repeats?: Repeat[]; repeat?: Repeat } | null;   // the one selected shape, or null
  toggle: (mode: RepeatMode) => void;
  set: (i: number, r: Repeat) => void;
  expand: () => void;
  remove: () => void;
  say: (m: string) => void;
};

const U = 1, G = 0.45;                                 // a copy in the icons, and the gap between copies
const ICON_BOXES: Record<RepeatMode, Box[]> = {
  x: [0, 1, 2].map((i) => ({ lo: [i * (U + G), 0, 0] as V3, hi: [i * (U + G) + U, U, U] as V3 })),
  y: [0, 1, 2].map((i) => ({ lo: [0, i * (U + G), 0] as V3, hi: [U, i * (U + G) + U, U] as V3 })),
  z: [0, 1, 2].map((i) => ({ lo: [0, 0, i * (U + G)] as V3, hi: [U, U, i * (U + G) + U * 0.8] as V3 })),
  circle: Array.from({ length: 6 }, (_, i) => cube((2 * Math.PI * i) / 6, 1.9, 0)),
};
function cube(t: number, r: number, z: number): Box {
  const c = [Math.cos(t) * r, Math.sin(t) * r], h = 0.36;
  return { lo: [c[0] - h, c[1] - h, z], hi: [c[0] + h, c[1] + h, z + 0.36] };
}
const NAMES: Record<RepeatMode, string> = { x: "X", y: "Y", z: "Z", circle: "circle" };

export function repeatPanel(host: RepeatHost): { sync: (screen: Array<[number, number]>, toward: V3) => void } {
  const row = document.getElementById("repeatrow")!, fields = document.getElementById("repeatfields")!, lines = document.getElementById("repeatlines")!;
  let drawnFor = "", linesFor = "";

  row.querySelectorAll<HTMLButtonElement>("[data-repeat]").forEach((b) => b.addEventListener("click", () => {
    if (!host.current()) { host.say("Select one shape to repeat"); return; }
    host.toggle(b.dataset.repeat as RepeatMode);
  }));
  document.getElementById("rexpand")!.addEventListener("click", () => host.expand());
  document.getElementById("rremove")!.addEventListener("click", () => host.remove());

  // one line of numbers per repeat; a bad entry puts the old value back
  const field = (label: string, value: number, step: number, put: (v: number) => void) => {
    const l = document.createElement("label"), input = document.createElement("input");
    input.type = "number"; input.step = String(step); input.value = String(Math.round(value * 10) / 10);
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") input.blur(); });
    input.addEventListener("change", () => { const v = Number(input.value); if (Number.isFinite(v)) put(v); else { host.say("That takes a number"); linesFor = ""; sync(null, null); } });
    l.append(label + " ", input);
    return l;
  };
  let spiral = false;
  const lineFor = (r: Repeat, i: number) => {
    const div = document.createElement("div"), set = (patch: Partial<Repeat>) => host.set(i, { ...r, ...patch });
    div.className = "rline";
    const name = document.createElement("span"); name.textContent = NAMES[r.mode]; div.append(name);
    if (r.mode === "circle" && spiral) name.textContent = "turn";               // with an axis, its count is copies to a turn
    div.append(field("×", r.count, 1, (v) => set({ count: Math.max(1, Math.min(MAX_COPIES, Math.round(v))) })));
    if (r.mode === "circle") div.append(field("r", r.radius, 1, (v) => set({ radius: Math.max(1, v) })));
    else div.append(field("gap", r.gap, 1, (v) => set({ gap: Math.max(0, v) })));
    return div;
  };

  const sync = (screen: Array<[number, number]> | null, toward: V3 | null) => {
    if (screen && toward) {
      const key = JSON.stringify([screen.flat(), toward].map((q) => q.map((x) => x.toFixed(3))));
      if (key !== drawnFor) {
        drawnFor = key;
        row.querySelectorAll<HTMLButtonElement>("[data-repeat]").forEach((b) => { b.innerHTML = boxesIcon(ICON_BOXES[b.dataset.repeat as RepeatMode], screen, toward); });
      }
    }
    const s = host.current(), stages = s ? stagesOf(s) : [];
    row.querySelectorAll<HTMLButtonElement>("[data-repeat]").forEach((b) => b.setAttribute("aria-pressed", String(stages.some((r) => r.mode === b.dataset.repeat))));
    fields.hidden = !stages.length;
    // redrawn only when the repeats change, and never while a number is being typed
    const key = JSON.stringify(stages);
    if (key === linesFor || lines.contains(document.activeElement)) return;
    linesFor = key;
    spiral = stages.some((r) => r.mode === "circle") && stages.some((r) => r.mode !== "circle");
    lines.replaceChildren(...stages.map(lineFor));
  };
  return { sync: (screen, toward) => sync(screen, toward) };
}
