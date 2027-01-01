import type { V2 } from "../src/model/geom";

/**
 * Editable Bézier outlines for the 2D mode (Illustrator-style). A shape keeps its curves here (`ProfileShape.path`);
 * its `profile` polyline is always regenerated from them (model.ts syncProfile), so every tool that reads polylines
 * keeps working. Handles are stored relative to their anchor.
 *   corner: handles independent (or none) · smooth: handles on one line · symmetric: on one line and the same length
 */
export type AnchorKind = "corner" | "smooth" | "symmetric";
export type Anchor = { p: V2; in?: V2; out?: V2; kind: AnchorKind };
export type PathRing = { anchors: Anchor[]; closed: boolean };
export type ShapePath = { outer: PathRing; holes: PathRing[] };

export const FLATTEN_TOL = 0.2;   // world units: a 100-unit object stays round to 1/500 of its size
const MAX_DEPTH = 12;

const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
const mul = (a: V2, k: number): V2 => [a[0] * k, a[1] * k];
const len = (a: V2) => Math.hypot(a[0], a[1]);
const isZero = (v?: V2) => !v || (Math.abs(v[0]) < 1e-9 && Math.abs(v[1]) < 1e-9);

/** The four control points of the segment from anchor a to anchor b. */
export function segment(a: Anchor, b: Anchor): [V2, V2, V2, V2] {
  return [a.p, add(a.p, a.out ?? [0, 0]), add(b.p, b.in ?? [0, 0]), b.p];
}

export const segmentCount = (r: PathRing) => (r.closed ? r.anchors.length : Math.max(0, r.anchors.length - 1));
export const isStraight = (a: Anchor, b: Anchor) => isZero(a.out) && isZero(b.in);

export function cubicAt([p0, p1, p2, p3]: [V2, V2, V2, V2], t: number): V2 {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
}

/** Distance from point q to the line through a, b (or to a when a = b). */
function lineDist(q: V2, a: V2, b: V2) {
  const d = sub(b, a), L = len(d);
  if (L < 1e-12) return len(sub(q, a));
  return Math.abs(d[0] * (q[1] - a[1]) - d[1] * (q[0] - a[0])) / L;
}

/** Adaptive subdivision (de Casteljau) until the control points lie within `tol` of the chord. */
function flattenCubic(c: [V2, V2, V2, V2], tol: number, out: V2[], depth = 0) {
  const [p0, p1, p2, p3] = c;
  if (depth >= MAX_DEPTH || Math.max(lineDist(p1, p0, p3), lineDist(p2, p0, p3)) <= tol) { out.push(p3); return; }
  const m01 = mul(add(p0, p1), 0.5), m12 = mul(add(p1, p2), 0.5), m23 = mul(add(p2, p3), 0.5);
  const a = mul(add(m01, m12), 0.5), b = mul(add(m12, m23), 0.5), m = mul(add(a, b), 0.5);
  flattenCubic([p0, m01, a, m], tol, out, depth + 1);
  flattenCubic([m, b, m23, p3], tol, out, depth + 1);
}

/** The ring as a polyline (no repeated closing point). Straight segments add only their end point. */
export function flatten(r: PathRing, tol = FLATTEN_TOL): V2[] {
  const n = r.anchors.length;
  if (!n) return [];
  const out: V2[] = [r.anchors[0].p];
  for (let i = 0; i < segmentCount(r); i++) {
    const a = r.anchors[i], b = r.anchors[(i + 1) % n];
    if (isStraight(a, b)) out.push(b.p); else flattenCubic(segment(a, b), tol, out);
  }
  if (r.closed && out.length > 1) out.pop();   // the last point is the first anchor again
  return out;
}

/** Corner anchors through the points of an old polyline shape (rectangles, imported polygons). */
export const anchorsFromRing = (pts: readonly V2[], closed = true): PathRing =>
  ({ anchors: pts.map((p) => ({ p: [p[0], p[1]] as V2, kind: "corner" as AnchorKind })), closed });

/** A circle/ellipse as four symmetric anchors (the usual 0.5523 handle length). */
export function ellipsePath(cx: number, cy: number, rx: number, ry: number): PathRing {
  const k = 0.5522847498;
  return { closed: true, anchors: [
    { p: [cx + rx, cy], in: [0, -ry * k], out: [0, ry * k], kind: "symmetric" },
    { p: [cx, cy + ry], in: [rx * k, 0], out: [-rx * k, 0], kind: "symmetric" },
    { p: [cx - rx, cy], in: [0, ry * k], out: [0, -ry * k], kind: "symmetric" },
    { p: [cx, cy - ry], in: [-rx * k, 0], out: [rx * k, 0], kind: "symmetric" },
  ] };
}

/**
 * The Curvature tool: a smooth curve through every point (Catmull-Rom → Bézier, tension 1/6); a point marked corner
 * stays sharp. Open ends get no outer handle.
 */
export function catmullToBezier(points: ReadonlyArray<{ p: V2; corner?: boolean }>, closed: boolean): PathRing {
  const n = points.length;
  const anchors: Anchor[] = points.map(({ p, corner }, i) => {
    const prev = closed ? points[(i - 1 + n) % n] : points[i - 1], next = closed ? points[(i + 1) % n] : points[i + 1];
    if (corner || !prev || !next || n < 3) return { p: [p[0], p[1]], kind: "corner" };
    const t = mul(sub(next.p, prev.p), 1 / 6);
    return { p: [p[0], p[1]], in: mul(t, -1), out: t, kind: "symmetric" };
  });
  return { anchors, closed };
}

/**
 * Moving one handle: a symmetric anchor mirrors it exactly, a smooth one keeps the other handle's length on the
 * opposite side, a corner leaves the other alone. `breakIt` (Alt) makes the anchor a corner first.
 */
export function setHandle(a: Anchor, side: "in" | "out", v: V2, breakIt = false): Anchor {
  const kind: AnchorKind = breakIt ? "corner" : a.kind;
  const other = side === "in" ? "out" : "in", next: Anchor = { ...a, kind, [side]: v };
  if (kind === "symmetric") next[other] = mul(v, -1);
  else if (kind === "smooth") {
    const L = len(a[other] ?? [0, 0]), l = len(v);
    if (L > 1e-9 && l > 1e-9) next[other] = mul(v, -L / l);
  }
  return next;
}

/** Anchor Point tool: a corner becomes smooth (handles along its neighbours' direction); a curved anchor becomes a corner. */
export function convertAnchor(r: PathRing, i: number): PathRing {
  const n = r.anchors.length, a = r.anchors[i];
  let next: Anchor;
  if (a.kind !== "corner" || !isZero(a.in) || !isZero(a.out)) next = { p: a.p, kind: "corner" };
  else {
    const prev = r.anchors[(i - 1 + n) % n], nx = r.anchors[(i + 1) % n];
    const hasPrev = r.closed || i > 0, hasNext = r.closed || i < n - 1;
    const t = mul(sub(hasNext ? nx.p : a.p, hasPrev ? prev.p : a.p), 1 / 6);
    next = { p: a.p, in: hasPrev ? mul(t, -1) : undefined, out: hasNext ? t : undefined, kind: "symmetric" };
  }
  return { ...r, anchors: r.anchors.map((x, k) => (k === i ? next : x)) };
}

export const deleteAnchor = (r: PathRing, i: number): PathRing | null =>
  r.anchors.length <= (r.closed ? 3 : 2) ? null : { ...r, anchors: r.anchors.filter((_, k) => k !== i) };

/** SVG path data with real curves (for export: Figma gets editable Béziers). */
export function ringToSvg(r: PathRing, map: (p: V2) => V2 = (p) => p, digits = 2): string {
  const f = (v: number) => String(Math.round(v * 10 ** digits) / 10 ** digits), pt = (p: V2) => { const q = map(p); return `${f(q[0])} ${f(q[1])}`; };
  const n = r.anchors.length;
  if (!n) return "";
  let d = `M${pt(r.anchors[0].p)}`;
  for (let i = 0; i < segmentCount(r); i++) {
    const a = r.anchors[i], b = r.anchors[(i + 1) % n];
    d += isStraight(a, b) ? `L${pt(b.p)}` : `C${pt(add(a.p, a.out ?? [0, 0]))} ${pt(add(b.p, b.in ?? [0, 0]))} ${pt(b.p)}`;
  }
  return r.closed ? d + "Z" : d;
}

/** Number of curved (non-straight) segments: used by tests and to tell a curved path from a polygon. */
export const curvedSegments = (r: PathRing) => {
  let c = 0;
  for (let i = 0; i < segmentCount(r); i++) if (!isStraight(r.anchors[i], r.anchors[(i + 1) % r.anchors.length])) c++;
  return c;
};
