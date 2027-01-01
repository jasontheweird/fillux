import { bezier, EASE_LIFT } from "../core/motion";
import { pointAlong, type MovePath, type Offset } from "./move-path";
export type { MovePath, Offset } from "./move-path";

/**
 * Simple motion for editor figures: presets with a few numbers, given to a shape, played by
 * every copy of it. Pure: where each part is at time t, so the web runtime, the editor preview and the video export all
 * agree frame for frame.
 * - appear: the part comes into place from above (or below), one copy after another (`stagger`);
 * - float:  it bobs up and down by `amount`, one bob per `duration`;
 * - spin:   it turns about its own vertical axis (or a level X or Y axis, `axis`), one turn per `duration`;
 *   float and spin run `times` bobs or turns (1 by default) in each loop, then rest. Each copy starts after the one
 *   before by `stagger` ms and by `lag` degrees of a turn (a stack of cards turning a little out of step, like a wave);
 * - draw:   its lines are drawn on, like a hand drawing them;
 * - move:   it travels from one point to another along a line or a curve (`path`, see move-path.ts), and
 *   comes back the same way on the way out when `back` is set; otherwise it stays there and starts again from the
 *   first point on the next loop. A shape can have
 *   several moves: they are legs of one trip, each starting where the one before ended, after it and its own wait
 *; the first leg's `back` and copy stagger go for the whole trip.
 * The figure plays them as one sequence: `loop`ed (in, hold, out the way it came, again) or `once` (in, then still).
 * The loop's length comes from the motions themselves (the longest way in, the hold, the way out, the last turn or bob
 * ending), or is set longer by hand (`length`).
 */
export type AnimKind = "appear" | "float" | "spin" | "draw" | "move";
export type Anim = {
  kind: AnimKind;
  duration: number;            // ms: how long it takes (float: one bob, spin: one turn)
  delay: number;               // ms before the first copy starts
  stagger: number;             // appear / draw: ms between one copy and the next
  lag?: number;                // float / spin: degrees each copy runs behind the one before (phase)
  times?: number;              // float / spin, played once: how many bobs or turns, then still at rest; none: forever
  around?: "self" | "group" | [number, number];   // spin: about its own centre (default), about the centre of every
                                                   // part spinning "group", or about the vertical line through (x, y)
  axis?: "x" | "y" | "z";      // spin: a world axis it turns about, through that centre (default z, the vertical)
  dir?: [number, number, number];   // spin about itself: the axis in the part's own frame (its width, height, face), set by
                                   // dragging it on the canvas; each copy of a repeat turns about its own (wins over `axis`)
  amount?: number;             // appear: how far it travels, float: how high it bobs (world units; default from the figure)
  from?: "above" | "below";    // appear
  path?: MovePath;             // move: where it starts and ends (offsets from where it is drawn), and its handles
  back?: boolean;              // move: comes back to the start on the way out (else stays, and starts over next loop)
  ease?: Ease;                 // move: how it gathers and loses speed along this leg (default in-out)
};
/**
 * A leg's velocity, as After Effects sets a keyframe's: a cubic-bezier [x1, y1, x2, y2] of progress
 * over time. x1 is the influence (0..1) of A's outgoing velocity, y1 / x1 its speed at A relative to the leg's average;
 * 1 - x2 is B's incoming influence and (1 - y2) / (1 - x2) its speed arriving. A name is a preset.
 */
export type Curve = [number, number, number, number];
export type EasePreset = "linear" | "in" | "out" | "inOut";
export type Ease = EasePreset | Curve;
/** `length`: the loop's length chosen by the user (ms; never shorter than the motions need; none: worked out). */
export type Motion = { play: "loop" | "once"; hover: boolean; hold: number; length?: number };
export type Pose = { shown: boolean; dz: number; turn: number; draw: number; shift: Offset };
/** What the choreography needs of a part: its motions, which copy of its shape it is, and its height. */
export type Mover = { anims?: Anim[]; copy?: number; copies?: number; height: number };

export const DEFAULT_MOTION: Motion = { play: "loop", hover: true, hold: 1200 };
export const ANIM_DEFAULTS: Record<AnimKind, Anim> = {
  appear: { kind: "appear", duration: 700, delay: 0, stagger: 120, from: "above" },
  float: { kind: "float", duration: 2400, delay: 0, stagger: 0, lag: 30 },
  spin: { kind: "spin", duration: 6000, delay: 0, stagger: 0, lag: 15 },
  draw: { kind: "draw", duration: 1200, delay: 0, stagger: 150 },
  move: { kind: "move", duration: 1500, delay: 0, stagger: 0, path: { from: [0, 0, 0], to: [80, 0, 0] }, back: true },
};
/** The presets: steady, starting slowly, arriving slowly, or both (the default). */
export const EASE_CURVES: Record<EasePreset, Curve> = {
  linear: [0, 0, 1, 1],
  in: [0.65, 0, 1, 1],
  out: [0, 0, 0.35, 1],
  inOut: [0.65, 0, 0.35, 1],
};
export const curveOf = (e?: Ease): Curve => (typeof e === "string" ? EASE_CURVES[e] : e ?? EASE_CURVES.inOut);
const easings = new Map<string, (t: number) => number>();
/** The easing function of a leg (built once per curve). */
export function easingOf(e?: Ease): (t: number) => number {
  const c = curveOf(e), key = c.join(",");
  let f = easings.get(key);
  if (!f) { f = bezier(...c); easings.set(key, f); }
  return f;
}
/** Whether the way out plays anything back (appear and draw always do; a move only when it comes back). */
export const reverses = (parts: readonly Mover[]) => parts.some((m) => (m.anims ?? []).some((a) => a.kind === "appear" || a.kind === "draw") || !!legsOf(m)[0]?.a.back);
const GAP = 300;                                                                // ms between the way out and the next way in

const startOf = (a: Anim, m: Pick<Mover, "copy">) => a.delay + a.stagger * (m.copy ?? 0);
type Leg = { a: Anim; path: MovePath; start: number };
/** A part's moves as the legs of one trip: each leg starts where the last one ended, once it is done and its own wait. */
export function legsOf(m: Pick<Mover, "anims" | "copy">): Leg[] {
  const legs: Leg[] = [];
  for (const a of m.anims ?? []) {
    if (a.kind !== "move") continue;
    const prev = legs[legs.length - 1], path = a.path ?? { from: [0, 0, 0], to: [0, 0, 0] };
    legs.push(prev ? { a, path: { ...path, from: prev.path.to }, start: prev.start + prev.a.duration + a.delay } : { a, path, start: startOf(a, m) });
  }
  return legs;
}
/** When everything that comes in has come in (the end of the way in), over all parts. */
export function introOf(parts: readonly Mover[]): number {
  let end = 0;
  for (const m of parts) {
    for (const a of m.anims ?? []) if (a.kind === "appear" || a.kind === "draw") end = Math.max(end, startOf(a, m) + a.duration);
    const last = legsOf(m).pop();
    if (last) end = Math.max(end, last.start + last.a.duration);
  }
  return end;
}
/** Where a part's trip has taken it at local time t: on the leg under way, or where the last one left it. */
function travelled(legs: readonly Leg[], t: number): Offset {
  let at = pointAlong(legs[0].path, 0);
  for (const g of legs) if (t >= g.start) at = pointAlong(g.path, easingOf(g.a.ease)(clamp01((t - g.start) / g.a.duration)));
  return at;
}
/** The length of one loop: in, hold, out (when anything plays back), a breath; or, with nothing coming in, the
 * longest float or spin. */
export function cycleOf(parts: readonly Mover[], motion: Motion): number {
  const auto = autoCycle(parts, motion);
  return motion.length ? Math.max(auto, motion.length) : auto;
}
function autoCycle(parts: readonly Mover[], motion: Motion): number {
  const intro = introOf(parts);
  if (intro > 0) return Math.max(intro * (reverses(parts) ? 2 : 1) + motion.hold + GAP, runsEnd(parts));
  return runsEnd(parts);
}
/** When a float's or spin's copy starts: after the delay, its copy's stagger and its lag (a share of one turn). */
const runStart = (a: Anim, m: Mover) => a.delay + a.stagger * (m.copy ?? 0) + (((a.lag ?? 0) * (m.copy ?? 0)) / 360) * a.duration;
/** How many bobs or turns a float or spin runs in one loop. */
export const runsOf = (a: Anim) => Math.max(1, Math.round(a.times ?? 1));
/** When the last float or spin of any copy has done its bobs or turns. */
export function runsEnd(parts: readonly Mover[]): number {
  let end = 0;
  for (const m of parts) for (const a of m.anims ?? []) if (a.kind === "float" || a.kind === "spin") end = Math.max(end, runStart(a, m) + runsOf(a) * a.duration);
  return end;
}
/** How long it holds still between coming in and going out: the hold, plus what a longer loop chosen by hand adds. */
export const holdOf = (parts: readonly Mover[], motion: Motion) => motion.hold + (introOf(parts) > 0 ? cycleOf(parts, motion) - autoCycle(parts, motion) : 0);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Every part's pose at time t (ms since the figure started playing). */
export function poseAt(parts: readonly Mover[], motion: Motion, t: number): Pose[] {
  const intro = introOf(parts), cycle = cycleOf(parts, motion), loop = motion.play === "loop";
  const tc = loop && cycle > 0 ? ((t % cycle) + cycle) % cycle : t;
  // the way out runs the way in backwards: time measured back from the end of the out phase
  const outStart = intro + holdOf(parts, motion), outT = loop && intro > 0 && reverses(parts) && tc >= outStart ? intro - (tc - outStart) : null;
  return parts.map((m) => {
    const pose: Pose = { shown: true, dz: 0, turn: 0, draw: 1, shift: [0, 0, 0] };
    // the trip: on the way out it comes back (every leg backwards) only when asked; else it stays at the end until the
    // next loop starts over
    const legs = legsOf(m);
    if (legs.length) pose.shift = travelled(legs, outT !== null && legs[0].a.back ? outT : tc);
    for (const a of m.anims ?? []) {
      const s = startOf(a, m);
      if (a.kind === "move") continue;
      if (a.kind === "appear" || a.kind === "draw") {
        const local = outT !== null ? outT : tc, p = EASE_LIFT(clamp01((local - s) / a.duration));
        if (local < s) { if (a.kind === "appear") pose.shown = false; else pose.draw = 0; continue; }
        if (a.kind === "appear") pose.dz += (1 - p) * (a.amount ?? m.height * 1.5 + 20) * (a.from === "below" ? -1 : 1);
        else pose.draw = Math.min(pose.draw, p);
      } else {
        // this copy waits for its start, runs its bobs or turns, and rests where it began until the loop starts again
        const since = tc - runStart(a, m);
        if (since < 0) continue;
        const phase = 2 * Math.PI * Math.min(runsOf(a), since / a.duration);
        if (a.kind === "float") pose.dz += Math.sin(phase) * (a.amount ?? Math.max(4, m.height * 0.4));
        else pose.turn += phase;
      }
    }
    return pose;
  });
}
/** When a figure played once is still for good (a loop never ends). */
export function endOf(parts: readonly Mover[], motion: Motion): number {
  if (motion.play === "loop") return moves(parts) ? Infinity : 0;
  return Math.max(introOf(parts), runsEnd(parts));
}
/** Whether a part moves at all (a figure with no motion is drawn once and left still). */
export const moves = (parts: readonly Mover[]) => parts.some((m) => (m.anims ?? []).length > 0);
