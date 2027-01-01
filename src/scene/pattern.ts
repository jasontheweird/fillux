import polygonClipping, { type MultiPolygon, type Pair, type Polygon } from "polygon-clipping";
import { cleanFill } from "./fill-paint";
import { artKey, cleanArt, SIDE, type Art } from "./pattern-art";
import { SQUIGGLES, SQUIGGLE_SIDE, SQUIGGLE_SPACING } from "./squiggle-tile";

/**
 * Pattern fills: dots, stripes or squiggles in a colour of their own over a side's plain fill. A side
 * is covered in its own plane, in world units, so the marks lean and turn with it and keep their size at any zoom. They
 * are drawn as real shapes, cut at the side's edge, so Figma gets plain vectors (it has no import for SVG patterns).
 */
export const PATTERN_KINDS = ["dots", "stripes", "squiggle"] as const;
/** `art`: the user's own (pattern-art.ts). */
export type PatternKind = (typeof PATTERN_KINDS)[number] | "art";
/** `size`: from one mark to the next, world units (of `art`: the width of one repeat); `angle` in degrees, 0 = along the side's width.
 * `wrap`: on a round side the marks go round with it (pattern-wrap.ts); else they lie flat as seen.
 * `color` is the marks'; an `art` of several colours keeps its own. */
export type Pattern = { kind: PatternKind; color: string; size: number; angle: number; art?: Art; wrap?: boolean };
export const PATTERN_SIZE = { min: 1, max: 100, start: 8 };
/** The most marks one side may hold; past it they are drawn larger, so a file never grows too heavy for Figma. */
export const MAX_MARKS = 2500;

const DOT = 0.27, STRIPE = 0.34, ROW = Math.sqrt(3) / 2;
const TILE = SQUIGGLE_SIDE / SQUIGGLE_SPACING;
/** Marks in one size × size square. */
const DENSITY: Record<(typeof PATTERN_KINDS)[number], number> = { dots: 1 / ROW, stripes: 0, squiggle: SQUIGGLES.length / (TILE * TILE) };

/** The same for the user's own: a mark with many corners weighs as several. */
const densityOf = (p: Pattern) => (p.kind !== "art" ? DENSITY[p.kind] : p.art ? (Math.max(p.art.marks.length, p.art.marks.reduce((t, m) => t + m.rings.flat().length, 0) / 24) * SIDE) / p.art.h : 0);

const isKind = (k: unknown): k is PatternKind => k === "art" || (PATTERN_KINDS as readonly unknown[]).includes(k);
/** A usable pattern (known kind, #RRGGBB colour, size in range, angle 0..360), or null. */
export function cleanPattern(p: unknown): Pattern | null {
  if (!p || typeof p !== "object") return null;
  const { kind, color, size, angle, art, wrap } = p as Record<string, unknown>, own = kind === "art" ? cleanArt(art) : null;
  if (!isKind(kind) || (kind === "art" && !own) || cleanFill(color, "") === "" || typeof size !== "number" || !Number.isFinite(size) || size <= 0) return null;
  const a = Number(angle ?? 0);
  return { kind, color: cleanFill(color), size: Math.min(PATTERN_SIZE.max, Math.max(PATTERN_SIZE.min, size)), angle: Number.isFinite(a) ? ((a % 360) + 360) % 360 : 0, ...(own ? { art: own } : {}), ...(wrap === true ? { wrap } : {}) };
}

/** Marks over a region, colour by colour (`c`: which of an art's; else 0): `curves` whole marks (control points of closed smooth curves), `cut` straight-sided ones and those the edge runs through. */
export type InkLayer = { c: number; curves: Pair[][][]; cut: Polygon[] };
export type Ink = { layers: InkLayer[]; capped: boolean };
type Box = [number, number, number, number];
type Mark = { rings: Pair[][]; smooth: boolean; c?: number; runs?: true };

const boxOf = (pts: readonly Pair[]): Box => pts.reduce<Box>((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const mid = (a: Pair, b: Pair): Pair => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
/** The smooth closed curve of some control points (quadratic pieces from midpoint to midpoint) as a polygon. */
const sampled = (c: readonly Pair[]): Pair[] => c.flatMap((p, i) => {
  const a = mid(c[(i + c.length - 1) % c.length], p), b = mid(p, c[(i + 1) % c.length]);
  return [0, 0.25, 0.5, 0.75].map((t): Pair => [0, 1].map((k) => (1 - t) ** 2 * a[k] + 2 * t * (1 - t) * p[k] + t * t * b[k]) as Pair);
});
// 8 control points this far out give a circle of radius 1 to within 0.3 %
const DOT_RING = Array.from({ length: 8 }, (_, i): Pair => [Math.cos((i * Math.PI) / 4) / 0.9252, Math.sin((i * Math.PI) / 4) / 0.9252]);

/** Every mark that may touch the box, in pattern space (one unit from mark to mark). */
function marksOver({ kind, art }: Pattern, [x0, y0, x1, y1]: Box): Mark[] {
  const span = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  if (kind === "stripes") return span(Math.floor(y0) - 1, Math.ceil(y1)).map((j) => ({ smooth: false, rings: [[[x0 - 1, j], [x1 + 1, j], [x1 + 1, j + STRIPE], [x0 - 1, j + STRIPE]]] }));
  if (kind === "dots") return span(Math.floor(y0 / ROW) - 1, Math.ceil(y1 / ROW) + 1).flatMap((j) => span(Math.floor(x0) - 1, Math.ceil(x1) + 1).map((i): Mark => {
    const cx = i + 0.5 + (j % 2 ? 0.5 : 0), cy = (j + 0.5) * ROW;
    return { smooth: true, rings: [DOT_RING.map(([x, y]): Pair => [cx + x * DOT, cy + y * DOT])] };
  }));
  if (kind === "art") {
    if (!art) return [];
    const high = art.h / SIDE;                                                 // a whole mark reaches up to one repeat past its own
    return span(Math.floor(y0 / high) - 1, Math.ceil(y1 / high)).flatMap((j) => span(Math.floor(x0) - 1, Math.ceil(x1)).flatMap((i) =>
      art.marks.map((m): Mark => ({ smooth: false, c: m.c, ...(m.runs ? { runs: true } : {}), rings: m.rings.map((r) => r.map(([x, y]): Pair => [(x + i * SIDE) / SIDE, (y + j * art.h) / SIDE])) }))));
  }
  return span(Math.floor(y0 / TILE) - 1, Math.ceil(y1 / TILE)).flatMap((j) => span(Math.floor(x0 / TILE) - 1, Math.ceil(x1 / TILE)).flatMap((i) =>
    SQUIGGLES.map((rings): Mark => ({ smooth: true, rings: rings.map((r) => r.map(([x, y]): Pair => [x / SQUIGGLE_SPACING + i * TILE, y / SQUIGGLE_SPACING + j * TILE])) }))));
}

/** A mark cut down to less than this (in size × size squares) reads as a speck of dirt on the edge: left out. */
const SPECK = 0.01;
const areaOf = (r: readonly Pair[]) => Math.abs(r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0)) / 2;
const apart = (a: Box, b: Box) => a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1];
/** True when a segment may run through the box (its own box meets it and the box's corners are not all to one side). */
function crosses(a: Pair, b: Pair, r: Box): boolean {
  if (apart(boxOf([a, b]), r)) return false;
  const side = ([[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]] as Pair[]).map(([x, y]) => Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])));
  return !(side.every((s) => s > 0) || side.every((s) => s < 0));
}
function holds(region: MultiPolygon, [x, y]: Pair): boolean {
  let inside = false;
  for (const ring of region.flat()) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
function cutTo(region: MultiPolygon, marks: Polygon[]): Polygon[] {
  if (!marks.length) return [];
  try { return polygonClipping.intersection(marks, region); } catch { /* the clipper gives up on some near-touching edges: one by one, then */ }
  return marks.flatMap((m) => { try { return polygonClipping.intersection([m], region); } catch { return []; } });
}

/** The pattern over a region of a side's plane (world units). */
export function inkOver(region: MultiPolygon, p: Pattern): Ink {
  const pts = region.flat(2);
  if (!pts.length) return { layers: [], capped: false };
  const a = (p.angle * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const turned = (q: Pair): Pair => [q[0] * cos + q[1] * sin, q[1] * cos - q[0] * sin];
  const b = boxOf(pts.map(turned)), w = b[2] - b[0], h = b[3] - b[1];
  const need = p.kind === "stripes" ? h / MAX_MARKS : Math.sqrt((w * h * densityOf(p)) / MAX_MARKS), size = Math.max(p.size, need);
  const inside = region.map((poly) => poly.map((ring) => ring.map((q) => turned(q).map((v) => v / size) as Pair)));
  const back = ([x, y]: Pair): Pair => [(x * cos - y * sin) * size, (x * sin + y * cos) * size];
  const box = b.map((v) => v / size) as Box, edges = inside.flat().flatMap((r) => r.map((q, i): [Pair, Pair] => [q, r[(i + 1) % r.length]]));
  const layers = new Map<number, { curves: Pair[][][]; whole: Polygon[]; crossing: Polygon[] }>();
  for (const m of marksOver(p, box)) {
    const mb = boxOf(m.rings[0]);
    if (apart(mb, box)) continue;
    const c = m.c ?? 0, l = layers.get(c) ?? { curves: [], whole: [], crossing: [] };
    layers.set(c, l);
    // one that runs on is cut together with its neighbours, which joins them
    if (m.runs || edges.some(([q, r]) => crosses(q, r, mb))) l.crossing.push(m.smooth ? m.rings.map(sampled) : m.rings);
    else if (holds(inside, m.rings[0][0])) { if (m.smooth) l.curves.push(m.rings.map((r) => r.map(back))); else l.whole.push(m.rings); }
  }
  const speck = p.kind === "art" ? SPECK / 100 : SPECK, placed = (polys: Polygon[]) => polys.map((poly) => poly.map((r) => r.map(back)));
  return { capped: size > p.size * 1.001, layers: [...layers].map(([c, l]) => ({ c, curves: l.curves, cut: [...placed(l.whole), ...placed(cutTo(inside, l.crossing).filter((poly) => areaOf(poly[0]) > speck))] })) };
}

const KEPT = 300;
const kept = new Map<string, Ink>();
/** inkOver, remembered: turning the camera or moving a solid asks for the same sides again and again. */
export function inkFor(region: MultiPolygon, p: Pattern): Ink {
  const key = `${p.kind}${p.art ? artKey(p.art) : ""} ${p.size} ${p.angle} ${region.map((poly) => poly.map((r) => r.map((q) => q.map((v) => Math.round(v * 1e3) / 1e3).join(",")).join(" ")).join("|")).join("/")}`;
  const ink = kept.get(key) ?? inkOver(region, p);
  kept.delete(key); kept.set(key, ink);                                       // last used, last to go
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return ink;
}

const r2 = (n: number) => Math.round(n * 100) / 100, xy = (p: Pair) => `${r2(p[0])} ${r2(p[1])}`;
/** The ink with its straight edges cut into steps no longer than `step`, so they can follow a round side. */
export const finer = (l: InkLayer, step: number): InkLayer => ({ ...l, cut: l.cut.map((poly) => poly.map((r) => r.flatMap((p, i) => {
  const q = r[(i + 1) % r.length], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step);
  return n < 2 ? [p] : Array.from({ length: n }, (_, k): Pair => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
}))) });

/** One colour of the ink as an SVG path, each point placed by `at` (a straight map of the plane keeps its curves; a round side bends them closely enough). */
export function inkPath({ curves, cut }: InkLayer, at: (p: Pair) => Pair): string {
  const curve = (c: readonly Pair[]) => { const q = c.map(at); return `M${xy(mid(q[q.length - 1], q[0]))}` + q.map((p, i) => `Q${xy(p)} ${xy(mid(p, q[(i + 1) % q.length]))}`).join("") + "Z"; };
  const ring = (r: readonly Pair[]) => `M${r.map((p) => xy(at(p))).join("L")}Z`;
  return curves.flat().map(curve).join("") + cut.flat().map(ring).join("");
}

/** The colour of a layer. */
export const inkColour = (p: Pattern, c: number) => (p.art && p.art.colors.length > 1 ? p.art.colors[c] ?? p.color : p.color);

/** A small square of the pattern as a CSS background (the Fill box's swatches). */
export function patternCss(p: Pattern, ground: string, across = 3.2): string {
  const side = 40, ink = inkFor([[[[0, 0], [side, 0], [side, side], [0, side]]]], { ...p, size: side / (p.kind === "art" ? 1 : across) });
  const marks = ink.layers.map((l) => `<path fill="${inkColour(p, l.c)}" fill-rule="evenodd" d="${inkPath(l, ([x, y]) => [x, side - y])}"/>`).join("");
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}"><path fill="${ground}" d="M0 0H${side}V${side}H0Z"/>${marks}</svg>`)}") center / cover`;
}
