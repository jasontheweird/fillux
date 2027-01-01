import type { V3 } from "../src/model/geom";
import { alignIcon } from "./align-icons";
import { flatPathIcon, pathIcon, type PathKind } from "./pathfinder-icons";

/**
 * The panels on the right of the canvas: Align and Shapes, two boxes stacked one above the other,
 * and File (name, save, export, library) at the bottom right; all open when the editor starts. Each shrinks to a single icon (its "–" button) and opens again from that icon; the
 * choice is remembered in this browser. The Shapes icons are drawn in 3D with the current view, like the Align ones.
 */
/** `flat`: draw the Shapes icons flat (2D) instead of in the current view. */
export type DockHost = { axes: () => Array<[number, number]>; toward: () => V3; flat?: () => boolean };

const STORE = "fillux-dock";

export function dock(host: DockHost): { sync: () => void; toggle: (id: string) => void; toggleAll: () => void } {
  const panels = Array.from(document.querySelectorAll<HTMLElement>(".dock .panel"));
  const saved = read();
  // the top column takes the height the boxes below leave it, and scrolls past that
  const top = document.getElementById("dock")!, bottom = document.getElementById("dock-bottom")!;
  const fit = () => { top.style.maxHeight = `${Math.max(120, window.innerHeight - top.offsetTop - bottom.offsetHeight - 24)}px`; };
  window.addEventListener("resize", fit);
  // the boxes change height on their own (a font arriving, a list growing, a box opening): fit again each time
  if (typeof ResizeObserver !== "undefined") { const ro = new ResizeObserver(() => fit()); ro.observe(bottom); for (const p of panels) ro.observe(p); }
  document.fonts?.ready.then(fit);
  const set = (p: HTMLElement, collapsed: boolean) => {
    p.classList.toggle("collapsed", collapsed);
    write({ ...read(), [p.id]: collapsed });
    fit();
  };
  for (const p of panels) {
    p.classList.toggle("collapsed", saved[p.id] === true);
    p.querySelector(".collapse")!.addEventListener("click", () => set(p, true));
    p.querySelector(".mini")!.addEventListener("click", () => set(p, false));
  }
  let drawnFor = "";
  // Divide has no 3D icon of its own: its markup icon comes back when the view leaves the flat icons
  const divideBtn = document.querySelector<HTMLButtonElement>('#shapespanel [data-bool="divide"]');
  const divide3d = divideBtn?.innerHTML ?? "";
  const sync = () => {
    fit();
    const flat = host.flat?.() ?? false;
    if (flat) {                                                        // flat icons never change with the view: draw once
      if (drawnFor === "flat") return;
      drawnFor = "flat";
      document.querySelectorAll<HTMLButtonElement>("#shapespanel [data-icon]").forEach((b) => { b.innerHTML = flatPathIcon(b.dataset.icon as PathKind); });
      if (divideBtn) divideBtn.innerHTML = flatPathIcon("divide");
      document.querySelector<HTMLElement>("#shapespanel .mini")!.innerHTML = flatPathIcon("unite");
      document.querySelector<HTMLElement>("#alignpanel .mini")!.innerHTML = alignIcon("min", 0, host.axes(), host.toward());
      return;
    }
    const axes = host.axes(), toward = host.toward(), key = JSON.stringify([axes.flat(), toward].map((q) => q.map((x) => x.toFixed(3))));
    if (key === drawnFor) return;
    drawnFor = key;
    document.querySelectorAll<HTMLButtonElement>("#shapespanel [data-icon]").forEach((b) => { b.innerHTML = pathIcon(b.dataset.icon as PathKind, axes, toward); });
    if (divideBtn) divideBtn.innerHTML = divide3d;
    const mini = (id: string, svg: string) => { document.querySelector<HTMLElement>(`#${id} .mini`)!.innerHTML = svg; };
    mini("alignpanel", alignIcon("min", 0, axes, toward));
    mini("shapespanel", pathIcon("unite", axes, toward));
  };
  const toggle = (id: string) => { const p = document.getElementById(id); if (p) set(p, !p.classList.contains("collapsed")); };
  /** Shift+Tab: every open box shrinks to its icon; all shrunk: all open. */
  const toggleAll = () => {
    const open = panels.some((p) => !p.classList.contains("collapsed"));
    for (const p of panels) set(p, open);
  };
  return { sync, toggle, toggleAll };
}

// which panels are shrunk, kept per browser; storage may be unavailable (private window), then every panel opens
function read(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "{}") as Record<string, boolean>; } catch { return {}; }
}
function write(v: Record<string, boolean>) {
  try { localStorage.setItem(STORE, JSON.stringify(v)); } catch { /* not remembered; the panels still work */ }
}
