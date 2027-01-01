import polygonClipping, { type MultiPolygon, type Pair, type Polygon } from "polygon-clipping";
import type { Camera, Projector } from "../core/iso";
import { finer, inkColour, inkFor, inkPath, type Pattern } from "../scene/pattern";
import { chartFor } from "./pattern-wrap";
import { add, cross, dot, norm, scale, sub, type Face, type V3 } from "./geom";

/** A shape's (or a repeat copy's) own directions, its corner, where flat sides start their pattern, and its middle, where round ones do; half its size each way, and whether it is a ball. */
export type PatternFrame = { axes: [V3, V3, V3]; at: V3; mid: V3; half: V3; ball?: boolean };
export type PatternUse = { pattern?: Pattern; frames: readonly PatternFrame[] };

const FLAT = 0.9999, LYING = 0.7;
const joined = (polys: Polygon[]): MultiPolygon => { if (polys.length < 2) return polys; try { return polygonClipping.union(polys[0], ...polys.slice(1)); } catch { return polys; } };

/** The two directions a pattern runs in on a side facing `n`: along the shape's width on a lid, upright on a wall. */
function runs(n: V3, [x, y, z]: PatternFrame["axes"]): [V3, V3] {
  const inPlane = (a: V3) => norm(sub(a, scale(n, dot(a, n))));
  if (Math.abs(dot(n, z)) > LYING) { const u = inPlane(Math.abs(dot(n, x)) > FLAT ? y : x); return [u, cross(n, u)]; }
  const v = inPlane(z);
  return [cross(v, n), v];
}

/**
 * The pattern on one piece of a shape (its facets toward the viewer), as paths on screen, one for each colour. A flat piece is covered in its
 * own plane, so the marks lean with it; a round one (a cylinder's wall, a ball) is covered flat as seen, at its true size,
 * or, wrapped, on its own surface (pattern-wrap.ts). `faces`: every facet of the shape, `of`: those of the piece.
 */
export function pieceInk(P: Projector, C: Camera, whole: readonly Face[], of: readonly number[], f: PatternFrame, p: Pattern): { marks: Array<{ d: string; color: string }>; capped: boolean } | null {
  if (!of.length) return null;
  const faces = of.map((i) => whole[i]);
  const n = norm(faces[0].n), flat = faces.every((q) => dot(norm(q.n), n) > FLAT);
  const cover = (to: (q: V3) => Pair, back: (q: Pair) => Pair) => {
    const ink = inkFor(joined(faces.map((q) => [q.outer.map(to), ...q.holes.map((h) => h.map(to))])), p);
    const marks = ink.layers.map((l) => ({ d: inkPath(l, back), color: inkColour(p, l.c) })).filter((q) => q.d);
    return marks.length ? { marks, capped: ink.capped } : null;
  };
  const chart = !flat && p.wrap ? chartFor(whole, of, f) : null;
  if (chart) {
    const got = [0, 1].flatMap((half) => {
      const region = joined(of.filter((i) => chart.half(i) === half).flatMap((i) => { const q = chart.flat(i); return q ? [q] : []; }));
      if (!region.length) return [];
      const ink = inkFor(region, p), step = Math.min(p.size / 2, Math.max(...f.half) / 8);
      return [{ capped: ink.capped, marks: ink.layers.map((l) => ({ d: inkPath(finer(l, step), (q) => P(...chart.at(q, half)) as Pair), color: inkColour(p, l.c) })).filter((q) => q.d) }];
    });
    return got.some((g) => g.marks.length) ? { marks: got.flatMap((g) => g.marks), capped: got.some((g) => g.capped) } : null;
  }
  if (!flat) {
    const [ox, oy] = P(...f.mid), k = C.S || 1;
    return cover((q) => { const [x, y] = P(...q); return [(x - ox) / k, (oy - y) / k]; }, ([x, y]) => [ox + x * k, oy - y * k]);
  }
  const [u, v] = runs(n, f.axes), o = add(f.at, scale(n, dot(sub(faces[0].outer[0], f.at), n)));
  // the camera is a straight map, so three points place the whole plane
  const p0 = P(...o), pu = P(...add(o, u)), pv = P(...add(o, v));
  return cover((q) => { const d = sub(q, o); return [dot(d, u), dot(d, v)]; },
    ([a, b]) => [p0[0] + a * (pu[0] - p0[0]) + b * (pv[0] - p0[0]), p0[1] + a * (pu[1] - p0[1]) + b * (pv[1] - p0[1])]);
}
