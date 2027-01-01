import { add as add3, dot, scale as scale3, sub as sub3, type Plane, type V2 } from "../src/model/geom";
import { anchorsFromRing, ellipsePath, type Anchor, type PathRing, type ShapePath } from "./bezier";
import { PX_PER_UNIT, planePoint, radiusAt, syncProfile, type ProfileShape } from "./model";
import { strokeOutline } from "./path-ops";

/**
 * Giving an old shape (rectangle, ellipse, SVG-dropped polygon) an editable Bézier path the first time a pen tool
 * touches it. An ellipse becomes 4 symmetric anchors; a polygon keeps its corners, and its rounded corners turn into
 * arcs (two anchors with handles each), so the outline does not change.
 */
const CURVE_POINTS = 16;    // more points than this: a sampled curve (the editor's own ellipses use 72)

const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
const len = (a: V2) => Math.hypot(a[0], a[1]);
const unitv = (a: V2): V2 => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };

function ellipseOf(pts: readonly V2[]): PathRing {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return ellipsePath((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2);
}

/** A rounded corner as an arc: tangent points at r/tan(turn/2) along each edge, handles 4/3·tan(θ/4)·r long. */
function roundedRing(pts: readonly V2[], r: (i: number) => number): PathRing {
  const n = pts.length, anchors: Anchor[] = [];
  pts.forEach((p, i) => {
    const prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n], ri = r(i);
    const a = unitv(sub(prev, p)), b = unitv(sub(next, p));
    const cos = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])), inner = Math.acos(cos), theta = Math.PI - inner;
    if (ri <= 1e-6 || theta < 1e-3) { anchors.push({ p: [p[0], p[1]], kind: "corner" }); return; }
    const d = Math.min(ri / Math.tan(inner / 2), len(sub(prev, p)) / 2, len(sub(next, p)) / 2);
    const rr = d * Math.tan(inner / 2), h = (4 / 3) * Math.tan(theta / 4) * rr;
    const t1: V2 = [p[0] + a[0] * d, p[1] + a[1] * d], t2: V2 = [p[0] + b[0] * d, p[1] + b[1] * d];
    anchors.push({ p: t1, out: [-a[0] * h, -a[1] * h], kind: "corner" });
    anchors.push({ p: t2, in: [-b[0] * h, -b[1] * h], kind: "corner" });
  });
  return { anchors, closed: true };
}

export function pathOf(s: ProfileShape): ShapePath {
  if (s.path) return s.path;
  const outer = s.profile.outer.length > CURVE_POINTS ? ellipseOf(s.profile.outer)
    : s.radius > 0 || s.radii?.some((r) => r > 0) ? roundedRing(s.profile.outer, (i) => radiusAt(s, i))
    : anchorsFromRing(s.profile.outer);
  return { outer, holes: s.profile.holes.map((h) => (h.length > CURVE_POINTS ? ellipseOf(h) : anchorsFromRing(h))) };
}

/** The shape with an editable path (unchanged if it already has one). Balls stay balls. */
export const withPath = (s: ProfileShape): ProfileShape => (s.path || s.ball ? s : syncProfile({ ...s, path: pathOf(s) }));

/** Replace a shape's path (outer ring) and regenerate its polyline. */
export const setOuter = (s: ProfileShape, outer: PathRing): ProfileShape => syncProfile({ ...s, path: { outer, holes: s.path?.holes ?? [] } });

/**
 * Outline Stroke (Shift+Cmd+O): an open stroked path becomes the closed shape its stroke covers, with editable anchors
 * and no stroke left; it can then be cut, merged or thickened like any shape. Other shapes come back unchanged.
 */
export function outlineStroke(s: ProfileShape, nextId: () => number): ProfileShape[] {
  if (!s.path || s.path.outer.closed || !s.stroke) return [s];
  const { stroke, ...rest } = s;
  return strokeOutline(s.path.outer, stroke.width).map((p, i) =>
    syncProfile({ ...rest, id: i === 0 ? s.id : nextId(), fill: stroke.fill, path: p }));
}

export const STROKE_MIN = 0.5 / PX_PER_UNIT, STROKE_MAX = 40;   // world units: 0.5 px to 160 px in Figma
/** A new stroke width for an open path (world units; the Fill box warns when it is out of proportion to the object). */
export const withStrokeWidth = (s: ProfileShape, width: number): ProfileShape =>
  s.stroke ? syncProfile({ ...s, stroke: { ...s.stroke, width: Math.min(STROKE_MAX, Math.max(STROKE_MIN, width)) } }) : s;

/** A shape's path in another plane's coordinates (shapes on one plane: same normal up to sign, origins may differ). */
export function pathInPlane(s: ProfileShape, pl: Plane): ShapePath {
  const ps = pathOf(s);
  const pt = (q: V2): V2 => { const w = sub3(planePoint(s.plane, q), pl.o); return [dot(w, pl.u), dot(w, pl.v)]; };
  const vec = (h: V2): V2 => { const w = add3(scale3(s.plane.u, h[0]), scale3(s.plane.v, h[1])); return [dot(w, pl.u), dot(w, pl.v)]; };
  const ring = (r: PathRing): PathRing => ({ closed: r.closed, anchors: r.anchors.map((a) => ({ ...a, p: pt(a.p), ...(a.in ? { in: vec(a.in) } : {}), ...(a.out ? { out: vec(a.out) } : {}) })) });
  return { outer: ring(ps.outer), holes: ps.holes.map(ring) };
}

/** A new flat-plane shape from a curved result, with the look (thickness, colour, dashed) of the shape it came from. */
export const shapeFromPath = (path: ShapePath, pl: Plane, from: ProfileShape, id: number): ProfileShape =>
  syncProfile({ id, kind: "profile", profile: { outer: [], holes: [] }, plane: pl, thickness: from.thickness, radius: 0, ghost: from.ghost,
    ...(from.fill ? { fill: from.fill } : {}), path });
