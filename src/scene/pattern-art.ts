import polygonClipping, { type MultiPolygon, type Pair, type Polygon } from "polygon-clipping";
import { cleanFill } from "./fill-paint";

/**
 * A pattern made from the user's own drawing: one repeat of it, its width SIDE units, y up. The colours
 * never lie over each other, so they can be drawn in any order. A shape cut in half by the repeat's edge, its other half
 * at the opposite edge, is kept whole; `runs`: one that goes on for ever (a stripe), joined with its neighbours when drawn.
 */
export type ArtMark = { c: number; rings: Pair[][]; runs?: true };
export type Art = { name: string; h: number; colors: string[]; marks: ArtMark[]; ground?: string };
export const SIDE = 1000;
export const MAX_POINTS = 4000, MAX_PIECES = 600;
const TINY = SIDE * SIDE * 2e-6, WHOLE = 0.999;

const ringArea = (r: readonly Pair[]) => Math.abs(r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0)) / 2;
const areaOf = (m: MultiPolygon) => m.reduce((t, p) => t + ringArea(p[0]) - p.slice(1).reduce((s, h) => s + ringArea(h), 0), 0);
const open = (r: readonly Pair[]) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : [...r]);
const rounded = (r: readonly Pair[]) => open(r).map(([x, y]): Pair => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);

/**
 * One repeat out of coloured shapes, bottom to top, in a box w × h with y running down (as an SVG). A sentence for the
 * user when it cannot be one.
 */
export function artOf(name: string, w: number, h: number, shapes: ReadonlyArray<{ color: string; shape: MultiPolygon }>): Art | string {
  if (!(w > 0 && h > 0) || !shapes.length) return "Nothing to repeat there: the pattern needs filled or outlined shapes.";
  if (shapes.length > MAX_PIECES) return `That drawing has ${shapes.length} shapes; a pattern can repeat up to ${MAX_PIECES}.`;
  if (h / w > 20 || w / h > 20) return "That drawing is too long and thin to repeat.";
  const k = SIDE / w, high = Math.round(h * k * 10) / 10, cell: Polygon = [[[0, 0], [SIDE, 0], [SIDE, high], [0, high]]];
  const byColour = new Map<string, MultiPolygon>();
  let above: MultiPolygon = [], ground: string | undefined;
  try {
    for (const { color, shape } of [...shapes].reverse()) {
      const at = shape.map((p) => p.map((r) => r.map(([x, y]): Pair => [x * k, high - y * k])));
      const mine = polygonClipping.intersection(at, [cell]);
      if (!mine.length) continue;
      if (areaOf(mine) > WHOLE * SIDE * high) { ground = color; break; }        // it covers everything under it: the background
      const seen = above.length ? polygonClipping.difference(mine, above) : mine;
      if (seen.length) byColour.set(color, [...(byColour.get(color) ?? []), ...seen]);
      above = above.length ? polygonClipping.union(above, mine) : mine;
    }
    const colors = [...byColour.keys()], marks = colors.flatMap((color, c) => joined(byColour.get(color)!, high).map((m) => ({ ...m, c })));
    if (!marks.length) return "That drawing is one plain colour: a pattern needs shapes on it.";
    const points = marks.reduce((t, m) => t + m.rings.reduce((s, r) => s + r.length, 0), 0);
    if (points > MAX_POINTS) return "That drawing is too detailed to repeat. Simplify it, or take a smaller part of it.";
    return { name: name.slice(0, 40) || "Pattern", h: high, colors, marks, ...(ground ? { ground } : {}) };
  } catch { return "That drawing could not be read as a pattern. Flattening it first may help."; }
}

/** The pieces of one colour, those cut by the repeat's edge made whole with their other half. */
function joined(m: MultiPolygon, high: number): Array<Omit<ArtMark, "c">> {
  const steps = [-1, 0, 1], all = steps.flatMap((i) => steps.flatMap((j) => m.map((p) => p.map((r) => r.map(([x, y]): Pair => [x + i * SIDE, y + j * high]))))) as MultiPolygon;
  const E = 0.5, whole: Array<Omit<ArtMark, "c">> = [], endless: MultiPolygon = [];
  for (const p of polygonClipping.union(all[0], ...all.slice(1))) {
    if (ringArea(p[0]) < TINY) continue;
    const xs = p[0].map((q) => q[0]), ys = p[0].map((q) => q[1]), box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    // reaching from the outer edge right into the middle repeat: it never ends
    if ((box[0] < -SIDE + E || box[2] > 2 * SIDE - E || box[1] < -high + E || box[3] > 2 * high - E) && box[2] > E && box[0] < SIDE - E && box[3] > E && box[1] < high - E) { endless.push(p); continue; }
    if (box[0] > -E / 100 && box[0] < SIDE - E / 100 && box[1] > -E / 100 && box[1] < high - E / 100) whole.push({ rings: p.map(rounded) });
  }
  const cell: Polygon = [[[0, 0], [SIDE, 0], [SIDE, high], [0, high]]];
  return [...whole, ...(endless.length ? polygonClipping.intersection(endless, [cell]).filter((p) => ringArea(p[0]) > TINY).map((p) => ({ rings: p.map(rounded), runs: true as const })) : [])];
}

const isPair = (p: unknown): p is Pair => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && Number.isFinite(v));
/** A usable repeat out of a file or the kept ones, or null. */
export function cleanArt(a: unknown): Art | null {
  if (!a || typeof a !== "object") return null;
  const { name, h, colors, marks, ground } = a as Partial<Record<keyof Art, unknown>>;
  if (typeof h !== "number" || !(h >= SIDE / 20 && h <= SIDE * 20) || !Array.isArray(colors) || !colors.length || colors.some((c) => cleanFill(c, "") === "")) return null;
  if (!Array.isArray(marks) || !marks.length || marks.length > MAX_POINTS) return null;
  const ok = marks.every((m: Partial<ArtMark> | null) => !!m && Number.isInteger(m.c) && m.c! >= 0 && m.c! < colors.length && Array.isArray(m.rings) && m.rings.length > 0 && m.rings.every((r) => Array.isArray(r) && r.length > 2 && r.every(isPair)));
  if (!ok || marks.reduce((t: number, m: ArtMark) => t + m.rings.flat().length, 0) > MAX_POINTS * 1.2) return null;
  return { name: typeof name === "string" ? name.slice(0, 40) : "Pattern", h, colors: colors.map((c) => cleanFill(c)), marks: (marks as ArtMark[]).map((m) => ({ c: m.c, rings: m.rings, ...(m.runs ? { runs: true as const } : {}) })), ...(cleanFill(ground, "") ? { ground: cleanFill(ground) } : {}) };
}

const keys = new WeakMap<Art, string>();
/** A short name for what a repeat looks like, the same for equal ones. */
export function artKey(a: Art): string {
  const had = keys.get(a);
  if (had) return had;
  const text = JSON.stringify([a.h, a.colors, a.marks]);
  let x = 5381, y = 52711;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); x = (Math.imul(x, 33) ^ c) >>> 0; y = (Math.imul(y, 31) + c) >>> 0; }
  const key = `${x.toString(36)}${y.toString(36)}${text.length.toString(36)}`;
  keys.set(a, key);
  return key;
}
