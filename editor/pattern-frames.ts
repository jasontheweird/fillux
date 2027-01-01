import { add, dot, norm, scale, sub, type V3 } from "../src/model/geom";
import type { PatternFrame } from "../src/model/pattern-ink";
import { baseMeshOf, type Shape } from "./model";
import { copiesOf, expandSteps, stagesOf } from "./repeat";

/**
 * Where a shape's pattern is held (pattern-ink.ts): its own three directions, from its own corner, one frame for every
 * repeat copy in the order the mesh holds them (repeat.ts withStages). A pattern so moves and turns with its shape.
 */
export const patternAxes = (s: Shape): [V3, V3, V3] => (s.kind === "profile" ? [norm(s.plane.u), norm(s.plane.v), norm(s.plane.n)] : s.axes ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);

export function patternFrames(s: Shape): PatternFrame[] {
  const mesh = baseMeshOf(s), axes = patternAxes(s), pts = mesh.faces.flatMap((f) => f.outer);
  if (!pts.length) return [];
  const along = axes.map((a) => pts.reduce(([lo, hi], p) => { const d = dot(p, a); return [Math.min(lo, d), Math.max(hi, d)]; }, [Infinity, -Infinity]));
  const at = (k: (r: number[]) => number) => axes.reduce<V3>((p, a, i) => add(p, scale(a, k(along[i]))), [0, 0, 0]);
  const one: PatternFrame = { axes, at: at((r) => r[0]), mid: at((r) => (r[0] + r[1]) / 2), half: along.map((r) => (r[1] - r[0]) / 2) as V3, ...(s.kind === "profile" && s.ball ? { ball: true } : {}) }, stages = stagesOf(s);
  if (copiesOf(stages) <= 1) return [one];
  return expandSteps(mesh, stages).reduce<PatternFrame[]>((all, step) => Array.from({ length: step.count }, (_, i) => i).flatMap((i) => {
    const to = step.at(i), o = to([0, 0, 0]);
    return all.map((f): PatternFrame => ({ ...f, axes: f.axes.map((a) => norm(sub(to(a), o))) as [V3, V3, V3], at: to(f.at), mid: to(f.mid) }));
  }), [one]);
}
/** What drawFilled needs of a shape's patterns: its own, and its frames when it or a side has one. */
export const patternUse = (s: Shape) => (s.pattern || s.faceFills?.some((f) => f.pattern) ? { pattern: s.pattern, frames: patternFrames(s) } : undefined);
