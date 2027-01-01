import type { Pair, Polygon } from "polygon-clipping";
import type { PatternFrame } from "./pattern-ink";
import { add, cross, dot, norm, scale, sub, type Face, type V3 } from "./geom";

/**
 * A pattern wrapped round a curved side. `chart` lays the side out flat: where each facet falls on the
 * sheet, and where a point of the sheet lies in space, so the pattern is drawn on the sheet and carried back.
 *  - A wall that bends one way only (a cylinder, a cone, a box's rounded corners) unrolls exactly: facet after facet is
 *    folded out along the edge it shares with the last, starting from the one that faces Iso, so the join is at the back.
 *  - A ball cannot be unrolled. Its near half and its far half are each spread from their middle, true to length along
 *    every line from it; the two meet on the rim as Iso sees it.
 * Both are held by the solid's own directions, so the pattern turns with it. Any other curved surface has no sheet.
 */
export type Chart = { flat: (face: number) => Polygon | null; half: (face: number) => number; at: (p: Pair, half: number) => V3 };

const BEND = Math.cos((40 * Math.PI) / 180);                                   // as fill.ts SMOOTH: facets closer than this are one surface
/** Towards Iso's eye, in a solid's own directions as it is first drawn. */
const NEAR: V3 = norm([1, 1, Math.SQRT2 * Math.tan(Math.PI / 6) / Math.sqrt(1 - Math.tan(Math.PI / 6) ** 2)]);
const key = (p: V3) => p.map((v) => Math.round(v * 1000)).join(",");
const inSpace = ([x, y, z]: V3, [a, b, c]: PatternFrame["axes"]): V3 => add(add(scale(a, x), scale(b, y)), scale(c, z));

export function chartFor(faces: readonly Face[], of: readonly number[], f: PatternFrame): Chart | null {
  return f.ball ? ballChart(faces, f) : wallChart(faces, of, f);
}

function ballChart(faces: readonly Face[], f: PatternFrame): Chart {
  const h = f.half, r = (h[0] + h[1] + h[2]) / 3 || 1;
  const turned = (m: V3) => { const u = norm(Math.abs(m[2]) > 0.99 ? [1, 0, 0] : cross([0, 0, 1], m)); return { m, u, v: cross(m, u) }; };
  const halves = [turned(NEAR), turned(scale(NEAR, -1))];
  /** A point of the ball as a direction from its middle, as if it were a perfect ball. */
  const way = (p: V3): V3 => { const d = sub(p, f.mid); return norm(f.axes.map((a, i) => dot(d, a) / (h[i] || 1)) as V3); };
  const which = faces.map((q) => (dot(way(scale(q.outer.reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / q.outer.length)), NEAR) >= 0 ? 0 : 1));
  return {
    half: (i) => which[i],
    flat: (i) => [faces[i].outer.map((p): Pair => {
      const { m, u, v } = halves[which[i]], q = way(p), far = Math.acos(Math.min(1, Math.max(-1, dot(q, m)))), a = dot(q, u), b = dot(q, v), l = Math.hypot(a, b) || 1;
      return [(a / l) * far * r, (b / l) * far * r];
    })],
    at: ([x, y], half) => {
      const { m, u, v } = halves[half], l = Math.hypot(x, y), far = l / r, s = l ? Math.sin(far) / l : 0;
      const q = add(scale(m, Math.cos(far)), add(scale(u, x * s), scale(v, y * s)));
      return add(f.mid, inSpace([q[0] * h[0], q[1] * h[1], q[2] * h[2]], f.axes));
    },
  };
}

type Laid = { ring: Pair[]; a: V3; e: V3; w: V3; ua: Pair; E: Pair };
const placed = ({ a, e, w, ua, E }: Omit<Laid, "ring">, p: V3): Pair => { const d = sub(p, a), x = dot(d, e), y = dot(d, w); return [ua[0] + E[0] * x - E[1] * y, ua[1] + E[1] * x + E[0] * y]; };

function wallChart(faces: readonly Face[], of: readonly number[], f: PatternFrame): Chart | null {
  const sharers = new Map<string, number[]>(), n = faces.map((q) => norm(q.n));
  const edges = (q: Face) => q.outer.flatMap((p, i) => { const a = key(p), r = q.outer[(i + 1) % q.outer.length], b = key(r); return a === b ? [] : [{ id: a < b ? `${a}|${b}` : `${b}|${a}`, p, r, a, b }]; });
  faces.forEach((q, i) => { for (const e of edges(q)) sharers.set(e.id, [...(sharers.get(e.id) ?? []), i]); });
  const beside = (i: number) => edges(faces[i]).flatMap((e) => (sharers.get(e.id) ?? []).filter((j) => j !== i && dot(n[i], n[j]) > BEND).map((j) => ({ ...e, j })));
  const eye = inSpace(NEAR, f.axes), side = new Set<number>(of), queue = [...of];
  while (queue.length) for (const { j } of beside(queue.pop()!)) if (!side.has(j)) { side.add(j); queue.push(j); }
  // a corner with facets all round it: the surface bends both ways there and does not unroll
  const open = new Set<string>(), all = new Set<string>();
  for (const i of side) { const near = new Set(beside(i).map((b) => b.id)); for (const e of edges(faces[i])) { all.add(e.a); if (!near.has(e.id)) { open.add(e.a); open.add(e.b); } } }
  if ([...all].some((c) => !open.has(c))) return null;

  const laid = new Map<number, Laid>();
  for (const at of [...side].sort((p, q) => dot(n[q], eye) - dot(n[p], eye))) {      // (a side cut in two is two sheets)
    if (laid.has(at)) continue;
    // upright along the solid's height where the side allows it, from the solid's middle
    const z = Math.abs(dot(n[at], f.axes[2])) > 0.99 ? f.axes[1] : f.axes[2], w = norm(sub(z, scale(n[at], dot(z, n[at])))), e = cross(w, n[at]);
    const a = sub(f.mid, scale(n[at], dot(sub(f.mid, faces[at].outer[0]), n[at]))), first = { a, e, w, ua: [0, 0] as Pair, E: [1, 0] as Pair };
    laid.set(at, { ...first, ring: faces[at].outer.map((p) => placed(first, p)) });
    for (const line = [at]; line.length;) {
      const i = line.shift()!, from = laid.get(i)!;
      for (const { j, p, r } of beside(i)) {
        if (laid.has(j)) continue;
        const ua = placed(from, p), ub = placed(from, r), l = Math.hypot(ub[0] - ua[0], ub[1] - ua[1]);
        if (l < 1e-6) continue;
        const e2 = norm(sub(r, p)), next = { a: p, e: e2, w: cross(n[j], e2), ua, E: [(ub[0] - ua[0]) / l, (ub[1] - ua[1]) / l] as Pair };
        laid.set(j, { ...next, ring: faces[j].outer.map((q) => placed(next, q)) });
        line.push(j);
      }
    }
  }
  const sheets = [...laid.values()].map((q) => ({ ...q, x0: Math.min(...q.ring.map((p) => p[0])), x1: Math.max(...q.ring.map((p) => p[0])), cx: q.ring.reduce((s, p) => s + p[0], 0) / q.ring.length, cy: q.ring.reduce((s, p) => s + p[1], 0) / q.ring.length }));
  /** How far outside a facet a point lies (0 or less: inside); facets run counter-clockwise on the sheet. */
  const outside = (q: Laid, [x, y]: Pair) => q.ring.reduce((m, [ax, ay], i) => { const [bx, by] = q.ring[(i + 1) % q.ring.length], l = Math.hypot(bx - ax, by - ay); return l < 1e-9 ? m : Math.max(m, ((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / l); }, -Infinity);
  let last = sheets[0];
  return {
    half: () => 0,
    flat: (i) => { const q = laid.get(i); return q ? [q.ring] : null; },
    at: (p) => {
      if (outside(last, p) > 1e-6) {
        let best = Infinity;
        for (const q of sheets) { if (p[0] < q.x0 - best || p[0] > q.x1 + best) continue; const d = outside(q, p); if (d < best) { best = d; last = q; if (d <= 1e-6) break; } }
      }
      const dx = p[0] - last.ua[0], dy = p[1] - last.ua[1], x = dx * last.E[0] + dy * last.E[1], y = dy * last.E[0] - dx * last.E[1];
      return add(last.a, add(scale(last.e, x), scale(last.w, y)));
    },
  };
}
