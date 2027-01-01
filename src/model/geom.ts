/**
 * Geometry for the shape builder: flat profiles (rings of 2D points), corner rounding, and extrusion into a
 * polyhedron the line renderer can draw. Units are world units; a plane maps profile (a, b) to 3D.
 */
export type V2 = [number, number];
export type V3 = [number, number, number];
/** A profile: one outer ring and any number of holes, each a closed list of points (no repeat of the first). */
export type Profile = { outer: V2[]; holes: V2[][] };
export type Plane = { o: V3; u: V3; v: V3; n: V3 };
/**
 * A face of a solid: a planar polygon (outer ring, optional holes) with its outward normal.
 * `part`: the piece of a cut solid it belongs to (editor/cuts.ts): faces of different parts never join into one surface.
 */
export type Face = { outer: V3[]; holes: V3[][]; n: V3; part?: string };
/**
 * `corners`: edges the renderer must treat as real corners even where the faces meet at a small angle.
 * `wires`: free lines with no face (the editor's Line tool), drawn where no nearer face covers them.
 */
export type Mesh = { faces: Face[]; corners: Array<[V3, V3]>; wires?: Array<[V3, V3]> };
/** Every point that sets where a mesh is and how big: its faces' outlines and its free lines' ends. */
export const meshPoints = (m: Mesh): V3[] => [...m.faces.flatMap((f) => f.outer), ...(m.wires ?? []).flat()];
/** A mesh's free lines carried by a map of points, to spread into the moved mesh (none: nothing). */
export const wiresBy = (m: Mesh, at: (p: V3) => V3): { wires?: Array<[V3, V3]> } => (m.wires?.length ? { wires: m.wires.map(([a, b]) => [at(a), at(b)] as [V3, V3]) } : {});

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => scale(a, 1 / (len(a) || 1));

/** Signed area of a 2D ring: positive when counter-clockwise. */
export function area(r: readonly V2[]): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length]; s += x0 * y1 - x1 * y0; }
  return s / 2;
}
export const ccw = (r: V2[]): V2[] => (area(r) < 0 ? [...r].reverse() : r);
export const cw = (r: V2[]): V2[] => (area(r) > 0 ? [...r].reverse() : r);

/** Primitive outlines, centred on (cx, cy). */
export const rectRing = (cx: number, cy: number, w: number, h: number): V2[] =>
  [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]];
export const ellipseRing = (cx: number, cy: number, rx: number, ry: number, n = 72): V2[] =>
  Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as V2; });
export const triangleRing = (cx: number, cy: number, w: number, h: number): V2[] =>
  [[cx - w / 2, cy + h / 2], [cx + w / 2, cy + h / 2], [cx, cy - h / 2]];

/**
 * Rounds the sharp corners of a ring with radius r (clamped to half of each neighbouring edge). Corners whose turn is
 * already gentle (a sampled curve) are left as they are. Returns the new ring and, for each rounded corner, the index
 * of its middle point (where a corner line is drawn, rule E5).
 */
/** `r`: one radius for every corner, or one per corner (the editor's Direct Selection rounds chosen corners). */
/** Straight pieces in a rounded corner: enough that an outlined solid shows a curve, not its facets. */
const CORNER_STEPS = 16;
export function roundRing(ring: readonly V2[], radius: number | readonly number[], steps = CORNER_STEPS): { ring: V2[]; mids: number[] } {
  const n = ring.length, out: V2[] = [], mids: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i + n - 1) % n], p = ring[i], b = ring[(i + 1) % n], r = typeof radius === "number" ? radius : radius[i] ?? 0;
    const ax = a[0] - p[0], ay = a[1] - p[1], bx = b[0] - p[0], by = b[1] - p[1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    const turn = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb || 1))));
    if (r <= 0 || turn > (170 * Math.PI) / 180 || la < 1e-9 || lb < 1e-9) {
      if (turn <= (150 * Math.PI) / 180) mids.push(out.length); // a sharp corner without rounding still gets its corner line
      out.push([p[0], p[1]]);
      continue;
    }
    // tangent distance for a fillet of radius r at an interior angle `turn`
    const t = Math.min(r / Math.tan(turn / 2), la / 2, lb / 2);
    const p1: V2 = [p[0] + (ax / la) * t, p[1] + (ay / la) * t], p2: V2 = [p[0] + (bx / lb) * t, p[1] + (by / lb) * t];
    for (let k = 0; k <= steps; k++) {
      const s = k / steps, w = 1 - s;
      // quadratic through the corner: the same curve hairline's fillet() draws
      out.push([w * w * p1[0] + 2 * w * s * p[0] + s * s * p2[0], w * w * p1[1] + 2 * w * s * p[1] + s * s * p2[1]]);
      if (k === steps / 2) mids.push(out.length - 1);
    }
  }
  return { ring: out, mids };
}

const to3 = (pl: Plane, [a, b]: V2): V3 => add(add(pl.o, pl.u, a), pl.v, b);

/**
 * A flat profile pushed `thickness` along its plane's normal: two rounded faces joined by flat side faces
 *. Corner lines are listed for every rounded or sharp corner of the profile.
 */
export function extrudeProfile(profile: Profile, pl: Plane, thickness: number, radius: number | readonly number[]): Mesh {
  // per-corner radii follow their corners when the outline is turned round to run counter-clockwise
  const flipped = area(profile.outer) < 0, n0 = profile.outer.length;
  const radii = typeof radius === "number" || !flipped ? radius : profile.outer.map((_, j) => radius[n0 - 1 - j] ?? 0);
  const outer = roundRing(ccw(profile.outer), radii);
  const holeRadius = typeof radius === "number" ? radius : 0;                 // per-corner radii are for the outline; holes stay sharp
  const holes = profile.holes.map((h) => roundRing(cw(h), holeRadius));
  const up = scale(pl.n, thickness);
  const lift = (p: V3): V3 => add(p, up);
  const outer3 = outer.ring.map((p) => to3(pl, p)), holes3 = holes.map((h) => h.ring.map((p) => to3(pl, p)));
  const n = norm(pl.n);
  const faces: Face[] = [
    { outer: outer3.map(lift), holes: holes3.map((h) => h.map(lift)), n },
    { outer: [...outer3].reverse(), holes: holes3.map((h) => [...h].reverse()), n: scale(n, -1) },
  ];
  const corners: Array<[V3, V3]> = [];
  const sides = (ring: V3[], mids: number[]) => {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const fn = norm(cross(sub(b, a), n));
      faces.push({ outer: [a, b, lift(b), lift(a)], holes: [], n: fn });
    }
    for (const m of mids) corners.push([ring[m], lift(ring[m])]);
  };
  sides(outer3, outer.mids);
  holes3.forEach((h, i) => sides(h, holes[i].mids));
  return { faces, corners };
}

/** Is a point inside a closed outline (even-odd)? */
export function inPolygon(r: readonly V2[], [x, y]: V2): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; }
  return c;
}
/** How far a point is from the line between a and b. */
export function toSegment(p: V2, a: V2, b: V2): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}
