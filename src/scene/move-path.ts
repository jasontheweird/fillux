/**
 * A move's path. A cubic Bézier from A to B:
 * `from` and `to` are the ends, as offsets from where the shape is drawn; `c1` is A's handle (from A) and `c2` B's handle
 * (from B), so a handle travels with its end when the end is dragged. Without handles the path is straight. Travel goes
 * by length along the curve, so the time set is spread evenly over the path and a bend does not rush or drag it.
 */
export type Offset = [number, number, number];
export type MovePath = { from: Offset; to: Offset; c1?: Offset; c2?: Offset };

const SAMPLES = 48;                                                             // pieces the curve is measured in

/** The curve's four control points (absolute offsets); a missing handle sits a third of the way along, i.e. straight. */
export function controlsOf(p: MovePath): [Offset, Offset, Offset, Offset] {
  const third = (a: Offset, b: Offset): Offset => [a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3, a[2] + (b[2] - a[2]) / 3];
  const plus = (a: Offset, d: Offset): Offset => [a[0] + d[0], a[1] + d[1], a[2] + d[2]];
  return [p.from, p.c1 ? plus(p.from, p.c1) : third(p.from, p.to), p.c2 ? plus(p.to, p.c2) : third(p.to, p.from), p.to];
}

/** The point at parameter u (0..1) of a cubic Bézier. */
export function bezierAt(c: readonly Offset[], u: number): Offset {
  const v = 1 - u, w = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u];
  return [0, 1, 2].map((k) => w[0] * c[0][k] + w[1] * c[1][k] + w[2] * c[2][k] + w[3] * c[3][k]) as Offset;
}

/** The point a fraction `f` (0..1) of the way along the path, by length. */
export function pointAlong(p: MovePath, f: number): Offset {
  const c = controlsOf(p), pts = Array.from({ length: SAMPLES + 1 }, (_, i) => bezierAt(c, i / SAMPLES));
  const len = [0];
  for (let i = 1; i <= SAMPLES; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  const total = len[SAMPLES];
  if (total < 1e-9) return [...p.from];
  const want = Math.max(0, Math.min(1, f)) * total;
  let i = 1;
  while (i < SAMPLES && len[i] < want) i++;
  const span = len[i] - len[i - 1], t = span > 0 ? (want - len[i - 1]) / span : 0;
  return bezierAt(c, (i - 1 + t) / SAMPLES);
}
