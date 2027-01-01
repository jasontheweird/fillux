import polygonClipping, { type MultiPolygon, type Pair, type Polygon } from "polygon-clipping";
import { gradientEnds, type Gradient } from "./gradient";

/**
 * Spray gradients: a gradient whose colours break up into grains of each other, as from a spray can,
 * in place of a smooth blend. Between two stops the first colour takes grains of the second, thicker and thicker up to
 * halfway; from there the second is the ground and takes grains of the first, thinner and thinner. The grains are real
 * shapes for Figma. Each one's place comes from its number, so it stays put when a stop is moved.
 */
export const GRAIN = { min: 0.5, max: 10, start: 0.75 };
/** The most grains one side may hold; past it they are drawn coarser, so a file never grows too heavy for Figma. */
export const MAX_GRAINS = 6000;
export type SprayLayer = { d: string; color: string };
type Box = readonly [number, number, number, number];

const HALF = Math.LN2;                       // grains thrown at random cover half the ground at this much grain area per area
const CELL = Math.sqrt(0.62 / HALF);         // one grain at most to a cell, every cell taken where half is covered; 0.62: a grain's mean area
const MEAN = 0.443;                          // how many of the cells are taken, over a whole blend

/** A number in 0..1 that is always the same for the same place. */
function chance(i: number, j: number, k: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245); h = Math.imul(h ^ (h >>> 16), 1597334677);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const areaOf = (m: MultiPolygon) => m.reduce((t, [r]) => t + Math.abs(r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0)) / 2, 0);
const boxOf = (pts: readonly Pair[]): [number, number, number, number] => pts.reduce<[number, number, number, number]>((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);

/** The size grains get on a region (px on screen): as asked, or coarser when there would be too many. */
export function grainOn(region: MultiPolygon, asked: number): { size: number; capped: boolean } {
  const least = Math.sqrt((areaOf(region) * MEAN) / MAX_GRAINS) / CELL;
  return { size: Math.max(asked, least), capped: least > asked * 1.001 };
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const path = (rings: readonly Pair[][]) => rings.map((r) => `M${r.map(([x, y]) => `${r1(x)} ${r1(y)}`).join("L")}Z`).join("");

/** The same with every step told from the last point: a third shorter, for thousands of small grains (kept in tenths, so no error adds up). */
const steps = (rings: readonly Pair[][]) => rings.map((r) => {
  const q = r.map(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);
  return `M${q[0][0] / 10} ${q[0][1] / 10}l${q.slice(1).map((p, i) => `${(p[0] - q[i][0]) / 10} ${(p[1] - q[i][1]) / 10}`).join(" ")}z`;
}).join("");

/** An uneven little four-sided grain about a point. */
function grain(i: number, j: number, x: number, y: number, size: number): Pair[] {
  const turn = chance(i, j, 4) * Math.PI, r = size * (0.42 + 0.3 * chance(i, j, 5));
  return [0, 1, 2, 3].map((k): Pair => { const a = turn + (k + 0.5 * (chance(i, j, 6 + k) - 0.5)) * (Math.PI / 2), q = r * (0.8 + 0.4 * chance(i, j, 10 + k)); return [x + q * Math.cos(a), y + q * Math.sin(a)]; });
}

/**
 * The spray over a region on screen, as flat layers from the bottom up. `box`: where the gradient runs (gradient.ts
 * gradientDef); `size`: a grain's width in px. `cut`: everything cut to the region (a file); else the layers reach past
 * it and the canvas clips them, which is quicker while a solid is being turned.
 */
export function sprayLayers(g: Gradient, box: Box, region: MultiPolygon, size: number, cut: boolean): SprayLayer[] {
  const pts = region.flat(2);
  if (!pts.length || !(size > 0)) return [];
  const w = box[2] - box[0], h = box[3] - box[1], [u1, v1, u2, v2] = gradientEnds(g), from: Pair = [box[0] + u1 * w, box[1] + v1 * h];
  const dx = (u2 - u1) * w, dy = (v2 - v1) * h, len2 = dx * dx + dy * dy || 1, t = ([x, y]: Pair) => ((x - from[0]) * dx + (y - from[1]) * dy) / len2;
  const b = boxOf(pts), cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, cell = size * CELL, stops = g.stops;
  const far = 2 * (Math.hypot(b[2] - b[0], b[3] - b[1]) + Math.hypot(dx, dy) + Math.hypot(b[0] - from[0], b[1] - from[1])), len = Math.sqrt(len2), ux = dx / len, uy = dy / len;
  /** All that lies past `at` along the gradient. */
  const past = (at: number): Polygon => { const x = from[0] + dx * at, y = from[1] + dy * at; return [[[x - uy * far, y + ux * far], [x + uy * far, y - ux * far], [x + (uy + ux) * far, y + (uy - ux) * far], [x + (ux - uy) * far, y + (ux + uy) * far]]]; };
  const fit = (m: MultiPolygon): Pair[][] => { if (!cut) return m.flat(); try { return polygonClipping.intersection(m, region).flat(); } catch { return []; } };

  const mids = stops.slice(1).map((s, i) => (stops[i].at + s.at) / 2);
  const [i0, j0, i1, j1] = [(b[0] - cx) / cell, (b[1] - cy) / cell, (b[2] - cx) / cell, (b[3] - cy) / cell];
  const colours = stops.map((): Array<{ to: number; ring: Pair[] }> => []);   // the grains by the ground they lie on, and whose colour they have
  for (let j = Math.floor(j0) - 1; j <= Math.ceil(j1); j++) for (let i = Math.floor(i0) - 1; i <= Math.ceil(i1); i++) {
    const x = cx + (i + chance(i, j, 1)) * cell, y = cy + (j + chance(i, j, 2)) * cell, at = t([x, y]);
    const k = stops.findIndex((s, n) => n < stops.length - 1 && at >= s.at && at < stops[n + 1].at);
    if (k < 0) continue;
    const q = (at - stops[k].at) / (stops[k + 1].at - stops[k].at), p = Math.min(q, 1 - q);
    if (chance(i, j, 3) * HALF > -Math.log(1 - p)) continue;
    const ground = at < mids[k] ? k : k + 1;
    colours[ground].push({ to: ground === k ? k + 1 : k, ring: grain(i, j, x, y, size) });
  }
  const out: SprayLayer[] = [{ d: path(cut ? region.flat() : [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]]), color: stops[0].color }];
  mids.forEach((m, i) => { const d = path(fit([past(m)])); if (d) out.push({ d, color: stops[i + 1].color }); });
  const edges = cut ? region.flat().flatMap((r) => r.map((p, i): [Pair, Pair] => [p, r[(i + 1) % r.length]])) : [];
  const lies = edgeTest(edges, size, region);
  colours.forEach((all, ground) => {
    for (const to of [ground - 1, ground + 1]) {
      const mine = all.filter((q) => q.to === to).map((q) => q.ring);
      if (!mine.length) continue;
      const whole = cut ? mine.filter((r) => lies(r) === "in") : mine, crossing = cut ? mine.filter((r) => lies(r) === "edge") : [];
      const d = steps(whole) + (crossing.length ? steps(fit(crossing.map((r) => [r]))) : "");
      if (d) out.push({ d, color: stops[to].color });
    }
  });
  return out;
}

/** Tells for a grain whether it lies inside the region, outside it or on its edge; the edges are sorted into squares first, as thousands ask. */
function edgeTest(edges: ReadonlyArray<[Pair, Pair]>, size: number, region: MultiPolygon): (r: readonly Pair[]) => "in" | "out" | "edge" {
  const near = new Set<string>(), step = size * 2;
  for (const [a, b] of edges) {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (step / 2)));
    for (let i = 0; i <= n; i++) {
      const x = Math.floor((a[0] + ((b[0] - a[0]) * i) / n) / step), y = Math.floor((a[1] + ((b[1] - a[1]) * i) / n) / step);
      for (const p of [-1, 0, 1]) for (const q of [-1, 0, 1]) near.add(`${x + p},${y + q}`);
    }
  }
  const rings = region.flat();
  return (r) => {
    const [x, y] = r[0];
    if (near.has(`${Math.floor(x / step)},${Math.floor(y / step)}`)) return "edge";
    let inside = false;
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside ? "in" : "out";
  };
}
