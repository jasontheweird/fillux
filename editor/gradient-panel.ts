import { GRAIN } from "../src/scene/spray";
import { PX_PER_UNIT } from "./model";
import { colourAt, gradientCss, GRADIENT_PRESETS, type Gradient } from "../src/scene/gradient";

/**
 * The Fill box's gradient part, after Illustrator's Gradient panel: a bar with
 * the stops under it (click a stop to pick it and the colour picker sets its colour; drag it along; click the bar to
 * add one there; − takes the picked one off, two always stay), the angle, ⇆ to reverse, and ready-made gradients.
 * The box (fill-panel.ts) owns the selection; this part shows one gradient and hands back the edited copy.
 */
export type GradientHost = {
  /** Put this gradient on the selected shapes (undoable: one step; live drags pass false after the first). */
  apply: (g: Gradient, undoable: boolean) => void;
  /** The picked stop changed: the colour picker shows its colour. */
  picked: (hex: string) => void;
};

export function gradientPanel(box: HTMLElement, host: GradientHost) {
  const q = <T extends Element>(s: string) => box.querySelector<T>(s)!;
  const panel = q<HTMLElement>(".grad"), track = q<HTMLElement>(".grad-track"), stopsEl = q<HTMLElement>(".grad-stops");
  const sprayBtn = q<HTMLButtonElement>(".grad-spray"), grainIn = q<HTMLInputElement>("#gradgrain"), grainBox = q<HTMLElement>(".grad-grain");
  let grain = GRAIN.start;                                                     // the last width used, for the next spray
  const angleIn = q<HTMLInputElement>("#gradangle"), presets = q<HTMLElement>(".grad-presets");
  let shown: Gradient | null = null, pickedStop = 0;

  /** The bar and its stops. Stop buttons are kept and moved, not made again, so a stop being dragged stays under the pointer. */
  function draw() {
    if (!shown) return;
    track.style.background = gradientCss(shown);
    if (shown.grain) grain = shown.grain;
    sprayBtn.setAttribute("aria-pressed", String(!!shown.grain)); grainBox.hidden = !shown.grain;
    if (document.activeElement !== grainIn) grainIn.value = String(Math.round(grain * PX_PER_UNIT * 10) / 10);
    if (document.activeElement !== angleIn) angleIn.value = String(Math.round(shown.angle));
    const have = Array.from(stopsEl.children) as HTMLButtonElement[];
    if (have.length !== shown.stops.length) {
      stopsEl.replaceChildren(...shown.stops.map((_, i) => {
        const b = document.createElement("button");
        b.className = "grad-stop"; b.dataset.i = String(i);
        b.addEventListener("pointerdown", (e) => dragStop(e, Number(b.dataset.i)));
        return b;
      }));
    }
    (Array.from(stopsEl.children) as HTMLButtonElement[]).forEach((b, i) => {
      const st = shown!.stops[i];
      b.dataset.i = String(i); b.style.left = `${st.at * 100}%`; b.style.background = st.color;
      b.setAttribute("aria-pressed", String(i === pickedStop));
      b.title = `${st.color} at ${Math.round(st.at * 100)}%: drag along, click to pick`;
      b.setAttribute("aria-label", `Stop ${i + 1}, ${st.color}`);
    });
  }
  const edit = (g: Gradient, undoable = true) => { shown = g; draw(); host.apply(g, undoable); };
  const at = (e: PointerEvent) => { const r = track.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1))); };

  function dragStop(e: PointerEvent, i: number) {
    e.preventDefault(); e.stopPropagation();
    pickedStop = i; draw();
    if (shown) host.picked(shown.stops[i].color);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let first = true;
    // while dragging the stop keeps its place in the list (its button stays the same); sorted when let go
    const move = (ev: PointerEvent) => {
      if (!shown) return;
      edit({ ...shown, stops: shown.stops.map((s, k) => (k === i ? { ...s, at: Math.round(at(ev) * 1000) / 1000 } : s)) }, first);
      first = false;
    };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up);
      if (!shown || first) return;
      const moved = shown.stops[i], stops = [...shown.stops].sort((a, b) => a.at - b.at);
      pickedStop = stops.indexOf(moved);
      edit({ ...shown, stops }, false);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  }
  // click the bar: a new stop there, in the colour the gradient already has at that point
  track.addEventListener("pointerdown", (e) => {
    if (!shown) return;
    const t = Math.round(at(e) * 1000) / 1000, color = colourAt(shown, t);
    const stops = [...shown.stops, { at: t, color }].sort((a, b) => a.at - b.at);
    pickedStop = stops.findIndex((s) => s.at === t && s.color === color);
    edit({ ...shown, stops });
    host.picked(color);
  });
  q<HTMLButtonElement>(".grad-del").addEventListener("click", () => {
    if (!shown || shown.stops.length <= 2) return;
    const stops = shown.stops.filter((_, k) => k !== pickedStop);
    pickedStop = Math.min(pickedStop, stops.length - 1);
    edit({ ...shown, stops });
    host.picked(stops[pickedStop].color);
  });
  q<HTMLButtonElement>(".grad-rev").addEventListener("click", () => {
    if (!shown) return;
    edit({ ...shown, stops: shown.stops.map((s) => ({ ...s, at: Math.round((1 - s.at) * 1000) / 1000 })).reverse() });
  });
  angleIn.addEventListener("change", () => { if (shown && Number.isFinite(Number(angleIn.value))) { const { line: _l, ...rest } = shown; edit({ ...rest, angle: ((Number(angleIn.value) % 360) + 360) % 360 }); } });
  angleIn.addEventListener("keydown", (e) => { if (e.key === "Enter") angleIn.blur(); });
  sprayBtn.addEventListener("click", () => { if (!shown) return; const { grain: was, ...smooth } = shown; edit(was ? smooth : { ...smooth, grain }); });
  grainIn.addEventListener("change", () => { const v = Number(grainIn.value) / PX_PER_UNIT; if (shown && v > 0) edit({ ...shown, grain: Math.min(GRAIN.max, Math.max(GRAIN.min, v)) }); });
  grainIn.addEventListener("keydown", (e) => { if (e.key === "Enter") grainIn.blur(); });
  grainIn.addEventListener("blur", draw);                                      // out of range: the box shows what was taken
  presets.replaceChildren(...GRADIENT_PRESETS.map((g, i) => {
    const b = document.createElement("button");
    b.style.background = gradientCss(g); b.title = "Use this gradient"; b.setAttribute("aria-label", `Gradient ${i + 1}`);
    b.addEventListener("click", () => { pickedStop = 0; edit(shown?.grain ? { ...g, grain: shown.grain } : g); host.picked(g.stops[0].color); });
    return b;
  }));

  return {
    /** Turn the selection's fill into a gradient. */
    start: () => host.apply(shown ?? GRADIENT_PRESETS[0], true),
    /** Show the selection's gradient (null: a solid fill or nothing selected). */
    show(g: Gradient | null) {
      const was = shown;
      // the same gradient again (every render): leave the stops alone, a stop may be mid-drag
      if (JSON.stringify(g) === JSON.stringify(was)) { panel.hidden = !g; return; }
      shown = g;
      if (g && (!was || pickedStop >= g.stops.length)) pickedStop = 0;
      panel.hidden = !g;
      draw();
    },
    /** The colour picker set a colour: the picked stop takes it. True when a gradient took it. */
    colour(hex: string, undoable: boolean): boolean {
      if (!shown) return false;
      edit({ ...shown, stops: shown.stops.map((s, k) => (k === pickedStop ? { ...s, color: hex } : s)) }, undoable);
      return true;
    },
    shown: () => shown,
    pickedStop: () => pickedStop,
    /** An edit made on the canvas (gradient-bar.ts). */
    set(g: Gradient, undoable: boolean, stop = pickedStop) {
      pickedStop = stop;
      if (JSON.stringify(g) === JSON.stringify(shown)) draw(); else edit(g, undoable);
      host.picked(g.stops[pickedStop].color);
    },
    stopColour: () => shown?.stops[pickedStop]?.color ?? null,
  };
}
