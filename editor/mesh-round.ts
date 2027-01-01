import polygonClipping from "polygon-clipping";
import { area, extrudeProfile, type Face, type Mesh, type Plane, type Profile, type V2, type V3 } from "../src/model/geom";

/**
 * Rounding the corners of a stepped solid. A solid
 * from a 3D merge or cut whose faces are all level (tops and bottoms) or upright (sides) is a stack of layers, each a
 * plain outline pushed up between two heights. Its corners seen from above are the upright edges; each can take its
 * own radius (`radii`, keyed by the corner's x, y). The rounded solid is every layer's sides rounded at those corners,
 * and between layers only the flat parts that show (a top nothing stands on, an underside that overhangs), so the
 * joins between layers draw no line.
 */
export type Layer = { z0: number; z1: number; pieces: Profile[] };
/**
 * Which pair of faces is rounded (exactly one pair): z, the top and bottom (the upright corners round,
 * the default), or x / y, a pair of upright faces (the level edges across them round, as a card standing up). The work
 * is done with that axis turned to be z: a cyclic swap of coordinates, which keeps every face facing the same way.
 */
export type RoundAxis = "x" | "y" | "z";
const into = (axis: RoundAxis) => (p: V3): V3 => (axis === "x" ? [p[1], p[2], p[0]] : axis === "y" ? [p[2], p[0], p[1]] : p);
export const outOf = (axis: RoundAxis) => (p: V3): V3 => (axis === "x" ? [p[2], p[0], p[1]] : axis === "y" ? [p[1], p[2], p[0]] : p);
const mapMesh = (m: Mesh, f: (p: V3) => V3): Mesh => ({ faces: m.faces.map((q) => ({ outer: q.outer.map(f), holes: q.holes.map((h) => h.map(f)), n: f(q.n) })), corners: m.corners.map(([a, b]) => [f(a), f(b)]) });
/** The mesh with the chosen axis as z (z: the mesh itself). */
export const alongAxis = (m: Mesh, axis: RoundAxis): Mesh => (axis === "z" ? m : mapMesh(m, into(axis)));
const EPS = 1e-3;
/** The key of a corner seen from above (its x, y, to a thousandth). */
export const cornerKey = (x: number, y: number) => `${Math.round(x * 1e3) / 1e3},${Math.round(y * 1e3) / 1e3}`;

/** The solid as layers between its heights, or null when a face is slanted (or it has no faces). */
export function layersOf(m: Mesh): Layer[] | null {
  if (!m.faces.length) return null;
  const caps = m.faces.filter((f) => Math.abs(Math.abs(nz(f)) - 1) < EPS);
  if (m.faces.some((f) => !caps.includes(f) && Math.abs(nz(f)) > EPS)) return null;
  const level = (f: Face) => Math.round(f.outer[0][2] * 1e3) / 1e3;
  const levels = [...new Set(caps.map(level))].sort((a, b) => a - b);
  const plan = (f: Face): polygonClipping.Polygon => [f.outer, ...f.holes].map((r) => closed(r.map((p) => [snap(p[0]), snap(p[1])] as [number, number])));
  // going up: at each height, the material that ends there (tops) goes and the material that starts there (bottoms) comes
  let region: polygonClipping.MultiPolygon = [];
  const layers: Layer[] = [];
  levels.forEach((z, i) => {
    const at = caps.filter((f) => level(f) === z), tops = at.filter((f) => nz(f) > 0).map(plan), bottoms = at.filter((f) => nz(f) < 0).map(plan);
    if (tops.length && region.length) region = polygonClipping.difference(region, ...tops);
    if (bottoms.length) region = polygonClipping.union(region, ...bottoms);
    if (i + 1 < levels.length && region.length) layers.push({ z0: z, z1: levels[i + 1], pieces: region.filter(big).map(toProfile).filter((p) => p.outer.length >= 3) });
  });
  return layers.length ? layers : null;
}

/**
 * The most each corner can be rounded in every layer it is in: a fillet takes at most half of each
 * side next to it (as roundRing does), so a corner shared by a short layer and a long one rounds only as far as the
 * shorter side lets it, in both, and the layers stay one solid.
 */
export function cornerLimits(layers: readonly Layer[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of layers) for (const p of l.pieces) {
    const r = p.outer, n = r.length;
    r.forEach((q, i) => {
      const a = r[(i + n - 1) % n], b = r[(i + 1) % n], ax = a[0] - q[0], ay = a[1] - q[1], bx = b[0] - q[0], by = b[1] - q[1];
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), turn = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb || 1))));
      const most = (Math.min(la, lb) / 2) * Math.tan(turn / 2), k = cornerKey(q[0], q[1]);
      out.set(k, Math.min(out.get(k) ?? Infinity, most));
    });
  }
  return out;
}

/** The solid with its corners round the chosen axis rounded (radius by corner key, seen along it); itself when none is. */
export function roundedMesh(m0: Mesh, radii: Readonly<Record<string, number>>, axis: RoundAxis = "z"): Mesh {
  if (!Object.values(radii).some((r) => r > 0)) return m0;
  const key = axis + JSON.stringify(radii), hit = cache.get(m0);
  if (hit?.key === key) return hit.mesh;
  const m = alongAxis(m0, axis), layers = layersOf(m);
  if (!layers) return m0;
  const limits = cornerLimits(layers), radiusAt = (x: number, y: number) => { const k = cornerKey(x, y); return Math.min(radii[k] ?? 0, limits.get(k) ?? 0); };
  // each layer's upright sides as rounded, and its rounded outline seen from above
  const faces: Face[] = [], corners: Array<[V3, V3]> = [];
  const plans: polygonClipping.MultiPolygon[] = layers.map((l) => l.pieces.map((p) => {
    const pl: Plane = { o: [0, 0, l.z0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
    const solid = extrudeProfile(p, pl, l.z1 - l.z0, p.outer.map(([x, y]) => radiusAt(x, y)));
    faces.push(...solid.faces.slice(2)); corners.push(...solid.corners);     // [0] top and [1] bottom: made below, where they show
    const top = solid.faces[0];
    return [top.outer, ...top.holes].map((r) => closed(r.map((q) => [snap(q[0]), snap(q[1])] as [number, number])));
  }));
  // between layers only what shows: the lower layer's top where nothing stands on it, the upper's bottom where it overhangs
  for (let k = 0; k <= layers.length; k++) {
    const z = k < layers.length ? layers[k].z0 : layers[k - 1].z1, below = k > 0 ? plans[k - 1] : [], above = k < layers.length ? plans[k] : [];
    const up = below.length ? (above.length ? polygonClipping.difference(below, above) : below) : [];
    const down = above.length ? (below.length ? polygonClipping.difference(above, below) : above) : [];
    for (const poly of up) if (big(poly)) faces.push(capFace(poly, z, 1));
    for (const poly of down) if (big(poly)) faces.push(capFace(poly, z, -1));
  }
  const mesh: Mesh = axis === "z" ? { faces, corners } : mapMesh({ faces, corners }, outOf(axis));
  cache.set(m0, { key, mesh });
  return mesh;
}
const cache = new WeakMap<Mesh, { key: string; mesh: Mesh }>();

const nz = (f: Face) => f.n[2] / (Math.hypot(...f.n) || 1);
/** Coordinates to a ten-thousandth, so outlines that meet exactly are not split into slivers by rounding noise. */
const snap = (x: number) => Math.round(x * 1e4) / 1e4;
const closed = (r: Array<[number, number]>): polygonClipping.Ring => [...r, r[0]];
const MIN_PIECE = 0.05;                                                  // square units: a sliver left by the clipper
const ringArea = (r: polygonClipping.Ring) => Math.abs(area(r.slice(0, -1).map(([x, y]) => [x, y] as V2)));
const big = (poly: polygonClipping.Polygon) => ringArea(poly[0]) > MIN_PIECE;
/** A flat piece at height z facing up (1) or down (-1), its outline running the way that faces it. */
function capFace(poly: polygonClipping.Polygon, z: number, dir: 1 | -1): Face {
  const ring = (r: polygonClipping.Ring, outer: boolean) => {
    const pts = r.slice(0, -1).map(([x, y]) => [x, y] as V2), turnLeft = area(pts) > 0;
    const want = outer === (dir > 0);                                    // seen from the side it faces, the outline turns left
    return (turnLeft === want ? pts : [...pts].reverse()).map(([x, y]) => [x, y, z] as V3);
  };
  return { outer: ring(poly[0], true), holes: poly.slice(1).filter((h) => ringArea(h) > MIN_PIECE).map((h) => ring(h, false)), n: [0, 0, dir] };
}
/** A polygon from the clipper as an outline and holes (no closing point, no points in the middle of a straight side). */
function toProfile(poly: polygonClipping.Polygon): Profile {
  const ring = (r: polygonClipping.Ring) => straight(r.slice(0, -1).map(([x, y]) => [x, y] as V2));
  const [outer, ...holes] = poly.map(ring);
  return { outer, holes: holes.filter((h) => h.length >= 3) };
}
function straight(r: V2[]): V2[] {
  let out = r;
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], p = out[i], b = out[(i + 1) % out.length];
      const c = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]), l = Math.hypot(p[0] - a[0], p[1] - a[1]) * Math.hypot(b[0] - p[0], b[1] - p[1]);
      if (Math.abs(c) <= 1e-6 * (l || 1)) { out = out.filter((_, k) => k !== i); changed = true; break; }
    }
  }
  return out;
}
