import polygonClipping from "polygon-clipping";
import { inPolygon, add, area, ccw, cross, cw, dot, extrudeProfile, norm, roundRing, scale, sub, type Face, type Mesh, type Plane, type Profile, type V2, type V3 } from "../src/model/geom";
import type { Projector } from "../src/core/iso";
import { sideCentre, type FlatSide } from "./taper-mesh";

/**
 * Cutting a solid's faces into faces (the Scissors, C; ): a rounded side is one face until it is cut;
 * each part then takes its own tone, colour, gradient and outline. The solid itself does not change.
 *
 * Every face is laid out flat (its chart) and a cut is a straight line there, across the part it was made on:
 *  - a wall is unrolled: x is how far round the outline (0..1), y how far up (0..1);
 *  - a lid is its outline's box, 0..1 each way.
 * So cuts follow the solid when it is moved, turned, resized, thickened or tapered. Parts are named like a tree: "top",
 * "bottom", "r0.1" (ring 0, its second side), and cutting X gives X/a and X/b.
 */
/** `open`: on a side that runs all the way round, where it opens besides the cut (out of sight when the cut was made). */
export type Cut = { on: string; a: V2; b: V2; open?: number };
export type CutSource = { profile: Profile; plane: Plane; thickness: number; radii: number | readonly number[]; taper?: { top?: number; bottom?: number }; cuts?: readonly Cut[] };

/** A flat bit of a part: its outline (and holes) in the chart and how a chart point sits in space. */
type Bit = { ring: V2[]; holes: V2[][]; place: (q: V2) => V3; n: V3 };
type Part = { id: string; wall: boolean; bits: Bit[]; from: number; full: boolean };
export type Chart = { parts: Part[]; seams: Array<Array<[V3, V3]>>; marks: Array<{ ring: number; x: number }>; thickness: number; lengths: number[]; size: V2 };

const EPS = 1e-7, JOIN = Math.cos((40 * Math.PI) / 180);
const frac = (x: number) => { const f = x + EPS - Math.floor(x + EPS); return Math.max(0, f - EPS); };
/** Between two points; at the ends exactly them, so neighbouring facets share their corners to the last digit. */
const mix = (a: V3, b: V3, t: number): V3 => (Math.abs(t) < 1e-9 ? a : Math.abs(t - 1) < 1e-9 ? b : add(a, sub(b, a), t));
function newell(r: readonly V3[]): V3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
  return [x, y, z];
}

/** The solid's faces laid out, cut as asked. A cut whose part is gone (the outline was redrawn) is passed over. */
export function chartOf(s: CutSource): Chart {
  const pl = s.plane, n = norm(pl.n), whole = extrudeProfile(s.profile, pl, s.thickness, s.radii);
  const flipped = area(s.profile.outer) < 0, n0 = s.profile.outer.length;
  const radii = typeof s.radii === "number" || !flipped ? s.radii : s.profile.outer.map((_, j) => (s.radii as readonly number[])[n0 - 1 - j] ?? 0);
  const outer = roundRing(ccw(s.profile.outer), radii), holes = s.profile.holes.map((h) => roundRing(cw(h), typeof s.radii === "number" ? s.radii : 0));
  const d = dot(n, pl.o), up = scale(pl.n, s.thickness);
  const ends: Record<"top" | "bottom", FlatSide> = { top: { n, d: d + dot(n, up) }, bottom: { n: scale(n, -1), d: -d } };
  const end = (which: "top" | "bottom") => {
    const c = sideCentre(whole, ends[which]), k = s.taper?.[which] ?? 1;
    return ([a, b]: V2): V3 => { const p = add(add(add(pl.o, pl.u, a), pl.v, b), which === "top" ? up : [0, 0, 0]); return c ? add(c, sub(p, c), k) : p; };
  };
  const top = end("top"), bottom = end("bottom"), parts: Part[] = [], marks: Chart["marks"] = [], lengths: number[] = [];
  const xs = outer.ring.map((q) => q[0]), ys = outer.ring.map((q) => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), size: V2 = [Math.max(...xs) - x0 || 1, Math.max(...ys) - y0 || 1];
  const unit = (r: V2[]) => r.map(([x, y]) => [(x - x0) / size[0], (y - y0) / size[1]] as V2), back = ([x, y]: V2): V2 => [x0 + x * size[0], y0 + y * size[1]];
  for (const [id, at, k] of [["top", top, s.taper?.top ?? 1], ["bottom", bottom, s.taper?.bottom ?? 1]] as const)
    if (k > EPS) parts.push({ id, wall: false, from: 0, full: false, bits: [{ ring: unit(outer.ring), holes: holes.map((h) => unit(h.ring)), place: (q) => at(back(q)), n: ends[id].n }] });
  [outer, ...holes].forEach(({ ring, mids }, w) => {
    const len = ring.map((a, i) => { const b = ring[(i + 1) % ring.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); }), total = len.reduce((t, l) => t + l, 0) || 1;
    lengths.push(total);
    const start: number[] = []; let at = 0; for (const l of len) { start.push(at / total); at += l; }
    for (const m of mids) marks.push({ ring: w, x: start[m] });
    const bits = ring.map((a, i): Bit & { dir: V2; x: number; w: number } => {
      const b = ring[(i + 1) % ring.length], wide = len[i] / total, A = bottom(a), B = bottom(b), Bt = top(b), At = top(a);
      const out = cross(sub(add(add(pl.o, pl.u, b[0]), pl.v, b[1]), add(add(pl.o, pl.u, a[0]), pl.v, a[1])), n), q = norm(newell([A, B, Bt, At]));
      const place = ([x, y]: V2): V3 => { const t = wide > 0 ? (x - start[i]) / wide : 0; return mix(mix(A, B, t), mix(At, Bt, t), y); };
      return { ring: [[start[i], 0], [start[i] + wide, 0], [start[i] + wide, 1], [start[i], 1]], holes: [], place, n: Math.hypot(...q) < 0.5 ? norm(out) : dot(q, out) < 0 ? scale(q, -1) : q,
        dir: [(b[0] - a[0]) / (len[i] || 1), (b[1] - a[1]) / (len[i] || 1)], x: start[i], w: wide };
    }).filter((b) => b.w > 1e-9);
    // sides: runs of facets that turn gently into each other; a corner starts the next
    const turns = (i: number) => { const p = bits[(i + bits.length - 1) % bits.length].dir, q = bits[i].dir; return p[0] * q[0] + p[1] * q[1] < JOIN; };
    const first = bits.findIndex((_, i) => turns(i));
    if (first < 0) { parts.push({ id: `r${w}.0`, wall: true, bits, from: 0, full: true }); return; }
    let k = -1;
    for (let j = 0; j < bits.length; j++) {
      const i = (first + j) % bits.length;
      if (turns(i)) parts.push({ id: `r${w}.${++k}`, wall: true, bits: [], from: bits[i].x, full: false });
      parts[parts.length - 1].bits.push(bits[i]);
    }
  });
  const seams = (s.cuts ?? []).map((c) => {
    const i = parts.findIndex((p) => p.id === c.on), r = i < 0 ? null : split(parts[i], c);
    if (!r) return [];
    parts.splice(i, 1, r.a, r.b);
    return r.seam;
  });
  return { parts, seams, marks, thickness: s.thickness, lengths, size };
}

/** A part cut along the line: its two sides and the line itself in space; null when the line does not cross it. */
function split(part: Part, c: Cut): { a: Part; b: Part; seam: Array<[V3, V3]> } | null {
  // a wall's x runs round from where the part starts; a closed wall also opens at `open` (else opposite the cut), so one cut makes two sides
  const level = Math.abs(c.b[0] - c.a[0]) > EPS && Math.abs(c.b[1] - c.a[1]) < 1e-6;
  const dx = ((c.b[0] - c.a[0] + 1.5) % 1) - 0.5, from = part.full ? frac(c.open !== undefined && !level ? c.open : c.a[0] + (part.wall ? dx : c.b[0] - c.a[0]) / 2 + 0.5) : part.from;
  const u = part.wall ? (x: number) => frac(x - from) : (x: number) => x;
  const a: V2 = [u(c.a[0]), c.a[1]], b: V2 = part.wall ? [a[0] + dx, c.b[1]] : c.b;
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < EPS) return null;
  const side = ([x, y]: V2) => ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / L;
  const A: Bit[] = [], B: Bit[] = [], seam: Array<[V3, V3]> = [];
  const keep = (into: Bit[], bit: Bit, ring: V2[], holes: V2[][], shift: number) => {
    if (ring.length < 3 || Math.abs(area(ring)) < 1e-10) return;
    into.push({ ...bit, ring: ring.map(([x, y]) => [x - shift, y]), holes: holes.map((h) => h.map(([x, y]) => [x - shift, y])) });
  };
  for (const bit of part.bits) {
    if (!part.wall) {
      const far = 10, t: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], m: V2 = [-t[1], t[0]], p = (k: number, h: number): V2 => [a[0] + t[0] * k + m[0] * h, a[1] + t[1] * k + m[1] * h];
      for (const [into, h] of [[A, far], [B, -far]] as const)
        for (const [r, ...hs] of polygonClipping.intersection([bit.ring, ...bit.holes], [[p(-far, 0), p(far, 0), p(far, h), p(-far, h)]])) {
          const open = (q: V2[]) => q.slice(0, -1);
          keep(into, bit, ccw(open(r as V2[])), hs.map((q) => cw(open(q as V2[]))), 0);
        }
      continue;
    }
    const lo = Math.min(...bit.ring.map((q) => q[0])), hi = Math.max(...bit.ring.map((q) => q[0])), at = u(lo), shift = at - lo;
    // the facet the opening falls in is two: one at the end of the run, one at its start
    const pieces: Array<[V2[], number]> = part.full && at + (hi - lo) > 1 + EPS
      ? [[clip(bit.ring, (q) => 1 - shift - q[0]), shift], [clip(bit.ring, (q) => q[0] - (1 - shift)), shift - 1]] : [[bit.ring, shift]];
    for (const [ring, sh] of pieces) {
      const r = ring.map(([x, y]) => [x + sh, y] as V2);
      keep(A, bit, clip(r, side), [], sh); keep(B, bit, clip(r, (q) => -side(q)), [], sh);
    }
  }
  if (!A.length || !B.length) return null;
  const onLine = (q: V2, bit: Bit) => { const lo = Math.min(...bit.ring.map((r) => r[0])); return Math.abs(side(part.wall ? [q[0] - lo + u(lo), q[1]] : q)) < 1e-6; };
  for (const bit of A) for (const ring of [bit.ring, ...bit.holes]) ring.forEach((q, i) => {
    const r = ring[(i + 1) % ring.length], opening = part.full && !level && [q, r].every((p) => Math.abs(frac(p[0] - from + 1e-6) - 1e-6) < 2e-6);
    if ((onLine(q, bit) && onLine(r, bit)) || opening) seam.push([bit.place(q), bit.place(r)]);
  });
  const start = (bits: Bit[]) => (part.wall ? frac(from + Math.min(...bits.flatMap((q) => { const lo = Math.min(...q.ring.map((p) => p[0])); return [u(lo)]; }))) : 0);
  const whole = part.full && level;
  return { a: { id: `${part.id}/a`, wall: part.wall, bits: A, from: whole ? from : start(A), full: whole }, b: { id: `${part.id}/b`, wall: part.wall, bits: B, from: whole ? from : start(B), full: whole }, seam };
}
/** The part of a convex ring where `f` is not negative. */
function clip(ring: V2[], f: (q: V2) => number): V2[] {
  return ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length], a = f(p), b = f(q), out: V2[] = a >= -EPS ? [p] : [];
    if ((a > EPS && b < -EPS) || (a < -EPS && b > EPS)) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    return out;
  });
}

/** The cut solid's mesh: each face knows its part, and the cut lines are lines of the drawing. */
export function cutMesh(s: CutSource, plain: Mesh): Mesh {
  const c = chartOf(s);
  const faces = c.parts.flatMap((p) => p.bits.flatMap((b): Face[] => {
    const tidy = (r: V2[]) => { const q = r.map(b.place); return q.filter((x, i) => Math.hypot(...sub(x, q[(i + q.length - 1) % q.length])) > 1e-6); };
    const outer = tidy(b.ring);
    if (outer.length < 3 || Math.hypot(...newell(outer)) < 1e-9) return [];
    const turn = dot(newell(outer), b.n) < 0;
    return [{ outer: turn ? outer.reverse() : outer, holes: b.holes.map(tidy).filter((h) => h.length > 2).map((h) => (turn ? h.reverse() : h)), n: b.n, part: p.id }];
  }));
  return { faces, corners: [...plain.corners, ...c.seams.flat()] };
}

/** The part under a screen point and where in its chart; null on nothing. */
export function partAt(c: Chart, P: Projector, toward: V3, p: V2): { id: string; wall: boolean; ring: number; at: V2 } | null {
  let best: { part: Part; bit: Bit; depth: number } | null = null;
  for (const part of c.parts) for (const bit of part.bits) {
    if (dot(bit.n, toward) <= 1e-6) continue;
    const pts = bit.ring.map(bit.place), depth = pts.reduce((t, q) => t + dot(q, toward), 0) / pts.length;
    if ((!best || depth > best.depth) && inPolygon(pts.map((q) => P(...q) as V2), p) && !bit.holes.some((h) => inPolygon(h.map((q) => P(...bit.place(q)) as V2), p))) best = { part, bit, depth };
  }
  if (!best) return null;
  // the chart point whose place is under the pointer: Newton's steps (exact at once on a flat, untapered face)
  const at = (q: V2) => P(...best!.bit.place(q)) as V2, r = best.bit.ring;
  let q: V2 = [r.reduce((t, x) => t + x[0], 0) / r.length, r.reduce((t, x) => t + x[1], 0) / r.length];
  const h = Math.max(1e-5, (Math.max(...r.map((x) => x[0])) - Math.min(...r.map((x) => x[0]))) * 1e-2);
  for (let k = 0; k < 12; k++) {
    const o = at(q), dx = at([q[0] + h, q[1]]), dy = at([q[0], q[1] + 1e-2]), J = [(dx[0] - o[0]) / h, (dy[0] - o[0]) / 1e-2, (dx[1] - o[1]) / h, (dy[1] - o[1]) / 1e-2], det = J[0] * J[3] - J[1] * J[2];
    if (Math.abs(det) < 1e-12) break;
    const ex = p[0] - o[0], ey = p[1] - o[1];
    q = [q[0] + (ex * J[3] - ey * J[1]) / det, q[1] + (ey * J[0] - ex * J[2]) / det];
  }
  return { id: best.part.id, wall: best.part.wall, ring: best.part.wall ? Number(best.part.id.slice(1).split(".")[0]) : 0, at: q };
}

/** Where a side that runs all the way round is turned farthest from the viewer; undefined on other parts. */
export function hiddenPoint(c: Chart, id: string, toward: V3): number | undefined {
  const part = c.parts.find((p) => p.id === id);
  if (!part?.full) return undefined;
  const far = part.bits.reduce((m, b) => (dot(b.n, toward) < dot(m.n, toward) - 1e-9 ? b : m));
  return (Math.min(...far.ring.map((q) => q[0])) + Math.max(...far.ring.map((q) => q[0]))) / 2;
}

/** The cuts without cut `i` and those made on its two sides; the part it was on is whole again. */
export const withoutCut = (cuts: readonly Cut[], i: number): Cut[] => cuts.filter((c, k) => k !== i && !c.on.startsWith(cuts[i].on + "/"));
