import type { V3 } from "../src/model/geom";
import { alignShapes, alignToOrigin, distributeShapes, type Axis, type Where } from "./align";
import { alignIcon, type IconKind } from "./align-icons";
import type { Shape } from "./model";

/**
 * The Align panel (Illustrator's Shift+F7), the upper box on the right (see dock.ts): align the selected shapes' starts,
 * centres or ends along X, Y or Z (height), or space them evenly; Smart Guides on or off. With a key object (a selected
 * shape clicked once more) everything lines up on it and it stays put. "Align to" chooses between the selection (or
 * key object) and the artboard: the origin of the grid stands for it (align.ts alignToOrigin). One button shows the
 * one in use and switches to the other.
 */
export type AlignHost = {
  picked: () => Shape[];
  keyId: () => number | null;
  apply: (shapes: Shape[]) => void;   // replace these shapes (same ids) in the document, with an undo step
  say: (m: string) => void;
  guides: { get: () => boolean; set: (on: boolean) => void };
  axes: () => Array<[number, number]>;   // where one unit along X, Y and Z goes on screen in the current view
  toward: () => V3;                       // toward the viewer
};

const ARROW = `<path class="ic-axis" d="M4 12H19M15 8l4 4-4 4"/>`;

export function alignPanel(host: AlignHost): { sync: () => void } {
  const panel = document.getElementById("alignpanel")!;
  const box = document.getElementById("guides") as HTMLInputElement, to = document.getElementById("alignto")!;
  let drawnFor = "", toOrigin = false;
  const toggle = document.getElementById("alignto-toggle")!, toName = document.getElementById("alignto-name")!;
  toggle.addEventListener("click", () => { toOrigin = !toOrigin; sync(); });
  const sync = () => {
    box.checked = host.guides.get();
    toName.textContent = toOrigin ? "Artboard" : "Selection";
    toggle.setAttribute("aria-pressed", String(toOrigin));
    toggle.title = toOrigin ? "Lining up with the artboard: the grid's origin, where its two axes cross (Z: the floor); works on one shape. Click for Selection."
      : "Lining up with each other (or with the key object: click a selected shape once more). Click for Artboard.";
    to.textContent = toOrigin ? "" : host.keyId() !== null ? "key object" : "";
    // the icons are drawn in 3D with the view's own projection; redrawn only when the view changes
    const axes = host.axes(), toward = host.toward(), key = JSON.stringify([axes, toward].map((q) => q.map((x) => (Array.isArray(x) ? x.map((y) => y.toFixed(3)) : x.toFixed(3)))));
    if (key === drawnFor) return;
    drawnFor = key;
    axes.forEach(([dx, dy], i) => {
      const a = i as Axis, flat = Math.hypot(dx, dy) < 1e-6, deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const label = panel.querySelector<HTMLElement>(`[data-axis="${a}"]`)!;
      label.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g transform="${flat ? "" : `rotate(${deg.toFixed(1)} 12 12)`}">${ARROW}</g></svg>` + ["X", "Y", "Z"][a];
      label.classList.toggle("off", flat);
      panel.querySelectorAll<HTMLButtonElement>(`[data-align^="${a}:"], [data-dist="${a}"]`).forEach((b) => {
        const kind: IconKind = b.dataset.dist !== undefined ? "dist" : (b.dataset.align!.split(":")[1] as IconKind);
        b.innerHTML = alignIcon(kind, a, axes, toward);
        b.disabled = flat;
      });
    });
  };
  box.addEventListener("change", () => host.guides.set(box.checked));
  panel.querySelectorAll<HTMLButtonElement>("[data-align]").forEach((b) => b.addEventListener("click", () => {
    const [a, w] = b.dataset.align!.split(":"), picked = host.picked(), key = host.keyId();
    if (toOrigin) { if (!picked.length) { host.say("Select the shapes to align to the artboard"); return; } host.apply(alignToOrigin(picked, Number(a) as Axis, w as Where)); return; }
    if (picked.length < 2) { host.say("Select two or more shapes to align (or switch to Artboard)"); return; }
    host.apply(alignShapes(picked, Number(a) as Axis, w as Where, key));
  }));
  panel.querySelectorAll<HTMLButtonElement>("[data-dist]").forEach((b) => b.addEventListener("click", () => {
    const picked = host.picked(), key = host.keyId();
    if (picked.length < (key === null ? 3 : 2)) { host.say(key === null ? "Select three or more shapes to space evenly" : "Select two or more shapes"); return; }
    host.apply(distributeShapes(picked, Number(b.dataset.dist) as Axis, key));
  }));
  return { sync };
}
