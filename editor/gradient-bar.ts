import { colourAt, gradientEnds, type Gradient } from "../src/scene/gradient";
import type { V2 } from "../src/model/geom";

/**
 * The gradient's bar on the object, as in Illustrator and Figma: while the Fill box is open and what
 * is picked has a gradient, its two ends and its stops lie on the canvas. Drag an end to turn or stretch the gradient
 * (Shift: 15° steps), the bar to move it, a stop along it; click the bar to add a stop there.
 */
export type Box = readonly [number, number, number, number];
export type BarHost = {
  /** The gradient being edited and the box it runs in on screen; null: no bar. */
  get: () => { g: Gradient; box: Box; picked: number } | null;
  /** The edited gradient; `first`: the start of a change (one undo step); `picked`: the stop now picked. */
  set: (g: Gradient, first: boolean, picked?: number) => void;
  render: () => void; say: (m: string) => void;
};
type El = (tag: "path" | "rect" | "circle", attrs: Record<string, string | number>) => void;
const HIT = 9, OFF = 14, CLICK_PX = 4, STEP = Math.PI / 12;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const wide = (b: Box): V2 => [b[2] - b[0] || 1, b[3] - b[1] || 1];

/** The gradient's ends on screen. */
export function endsOnScreen(g: Gradient, b: Box): [V2, V2] {
  const [x1, y1, x2, y2] = gradientEnds(g), [w, h] = wide(b);
  return [[b[0] + x1 * w, b[1] + y1 * h], [b[0] + x2 * w, b[1] + y2 * h]];
}
/** The gradient with its ends at these screen points; its angle follows (as the Angle field counts it). */
export function withEnds(g: Gradient, b: Box, from: V2, to: V2): Gradient {
  const [w, h] = wide(b), line = [(from[0] - b[0]) / w, (from[1] - b[1]) / h, (to[0] - b[0]) / w, (to[1] - b[1]) / h].map(r3) as [number, number, number, number];
  return { ...g, line, angle: r3((((Math.atan2(line[1] - line[3], line[2] - line[0]) * 180) / Math.PI) % 360 + 360) % 360) };
}
/** How far along the bar a point is, 0..1, and how far off it in px. */
export function along([a, b]: [V2, V2], p: V2): { t: number; off: number } {
  const d: V2 = [b[0] - a[0], b[1] - a[1]], l2 = d[0] ** 2 + d[1] ** 2 || 1, t = clamp01(((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2);
  return { t, off: Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t) };
}
/** The end turned about the other one to the nearest 15°. */
export function stepped(still: V2, p: V2): V2 {
  const l = Math.hypot(p[0] - still[0], p[1] - still[1]), a = Math.round(Math.atan2(p[1] - still[1], p[0] - still[0]) / STEP) * STEP;
  return [still[0] + Math.cos(a) * l, still[1] + Math.sin(a) * l];
}

export function gradientBar(host: BarHost) {
  type Grip = { kind: "end"; i: 0 | 1 } | { kind: "bar" } | { kind: "stop"; i: number };
  let drag: (Grip & { from: V2; g: Gradient; box: Box; moved: boolean; first: boolean }) | null = null;
  /** Stops sit beside the bar, so those at 0 and 1 leave the ends free to grab. */
  const stopAt = ([a, b]: [V2, V2], t: number): V2 => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n: V2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    return [a[0] + (b[0] - a[0]) * t + n[0] * OFF, a[1] + (b[1] - a[1]) * t + n[1] * OFF];
  };
  function grip(p: V2): Grip | null {
    const it = host.get();
    if (!it) return null;
    const ends = endsOnScreen(it.g, it.box), near = (q: V2) => Math.hypot(q[0] - p[0], q[1] - p[1]) < HIT;
    if (near(ends[1])) return { kind: "end", i: 1 };
    if (near(ends[0])) return { kind: "end", i: 0 };
    const order = [it.picked, ...it.g.stops.keys()], i = order.find((k) => it.g.stops[k] && near(stopAt(ends, it.g.stops[k].at)));
    if (i !== undefined) return { kind: "stop", i };
    return along(ends, p).off < 5 ? { kind: "bar" } : null;
  }
  return {
    /** A press given up (Esc, another tool, the window left). */
    cancel() { drag = null; },
    /** A press: true when the bar took it. */
    down(p: V2): boolean {
      const g = grip(p), it = host.get();
      if (!g || !it) return false;
      drag = { ...g, from: p, g: it.g, box: it.box, moved: false, first: true };
      if (g.kind === "stop") { host.set(it.g, false, g.i); host.render(); }
      return true;
    },
    move(p: V2, shift: boolean): boolean {
      if (!drag) return false;
      const d = drag, ends = endsOnScreen(d.g, d.box), by: V2 = [p[0] - d.from[0], p[1] - d.from[1]];
      if (!d.moved && Math.hypot(...by) < CLICK_PX) return true;
      d.moved = true;
      if (d.kind === "stop") {
        const t = r3(along(ends, p).t);
        host.set({ ...d.g, stops: d.g.stops.map((s, k) => (k === d.i ? { ...s, at: t } : s)) }, d.first, d.i);
      } else if (d.kind === "bar") host.set(withEnds(d.g, d.box, [ends[0][0] + by[0], ends[0][1] + by[1]], [ends[1][0] + by[0], ends[1][1] + by[1]]), d.first);
      else {
        const still = ends[1 - d.i], to = shift ? stepped(still, p) : p;
        if (Math.hypot(to[0] - still[0], to[1] - still[1]) < 2) return true;     // the two ends never fall together
        const g = d.i ? withEnds(d.g, d.box, still, to) : withEnds(d.g, d.box, to, still);
        host.set(g, d.first);
        host.say(`Gradient at ${Math.round(g.angle)}°. Shift: steps of 15°.`);
      }
      d.first = false;
      return true;
    },
    up(): boolean {
      if (!drag) return false;
      const d = drag, it = host.get();
      drag = null;
      if (!it) return true;
      if (d.kind === "bar" && !d.moved) {                                       // a click: a new stop, in the colour already there
        const t = r3(along(endsOnScreen(d.g, d.box), d.from).t), stop = { at: t, color: colourAt(d.g, t) }, stops = [...d.g.stops, stop].sort((a, b) => a.at - b.at);
        host.set({ ...d.g, stops }, true, stops.indexOf(stop));
      } else if (d.kind === "stop" && d.moved) {                                // in order again now that it is let go
        const mine = it.g.stops[d.i], stops = [...it.g.stops].sort((a, b) => a.at - b.at);
        host.set({ ...it.g, stops }, false, stops.indexOf(mine));
      }
      host.render();
      return true;
    },
    over: (p: V2) => grip(p)?.kind ?? null,
    draw(el: El) {
      const it = host.get();
      if (!it) return;
      const ends = endsOnScreen(it.g, it.box), [a, b] = ends, d = `M${a.join(" ")}L${b.join(" ")}`;
      el("path", { d, class: "gbar-under" }); el("path", { d, class: "gbar" });
      it.g.stops.forEach((s, i) => {
        const q = stopAt(ends, s.at), on = [a[0] + (b[0] - a[0]) * s.at, a[1] + (b[1] - a[1]) * s.at];
        el("path", { d: `M${on.join(" ")}L${q.join(" ")}`, class: "gbar" });
        el("rect", { x: q[0] - 5.5, y: q[1] - 5.5, width: 11, height: 11, rx: 2.5, fill: s.color, class: "gstop" + (i === it.picked ? " on" : "") });
      });
      el("circle", { cx: a[0], cy: a[1], r: 5, class: "gend" });
      el("rect", { x: b[0] - 4.5, y: b[1] - 4.5, width: 9, height: 9, class: "gend" });
    },
  };
}
