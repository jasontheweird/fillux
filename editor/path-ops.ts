import paper from "paper";
import { PaperOffset } from "paperjs-offset";
import type { V2 } from "../src/model/geom";
import type { Anchor, AnchorKind, PathRing, ShapePath } from "./bezier";

/**
 * Curve geometry through paper.js (headless): booleans on Bézier paths that return Bézier paths (curves stay editable,
 * as in Illustrator), nearest point and split for adding anchors, regions for the Shape Builder, and the stroke
 * outline (paperjs-offset). Only this file talks to paper.js; the editor works with PathRing / ShapePath.
 */
let ready = false;
function scope() {
  if (!ready) { paper.setup(new paper.Size(1, 1)); ready = true; }
  return paper;
}

/** paper.js has `area` on Path and CompoundPath but its typings leave it off PathItem. */
const areaAbs = (it: paper.PathItem | null) => (it ? Math.abs((it as paper.Path).area) : 0);
const isZero = (v?: V2) => !v || (Math.abs(v[0]) < 1e-9 && Math.abs(v[1]) < 1e-9);
const AREA_EPS = 1e-6;
const SAME_DIR = 1e-3;

function ringToPath(r: PathRing): paper.Path {
  const P = scope();
  return new P.Path({
    segments: r.anchors.map((a) => new P.Segment(new P.Point(a.p[0], a.p[1]),
      isZero(a.in) ? undefined : new P.Point(a.in![0], a.in![1]), isZero(a.out) ? undefined : new P.Point(a.out![0], a.out![1]))),
    closed: r.closed, insert: false,
  });
}

export function toPaper(s: ShapePath): paper.PathItem {
  const P = scope();
  if (!s.holes.length) return ringToPath(s.outer);
  return new P.CompoundPath({ children: [ringToPath(s.outer), ...s.holes.map(ringToPath)], fillRule: "evenodd", insert: false });
}

function kindOf(i: V2 | undefined, o: V2 | undefined): AnchorKind {
  if (isZero(i) || isZero(o)) return "corner";
  const li = Math.hypot(i![0], i![1]), lo = Math.hypot(o![0], o![1]);
  const cross = (i![0] * o![1] - i![1] * o![0]) / (li * lo), dotp = (i![0] * o![0] + i![1] * o![1]) / (li * lo);
  if (Math.abs(cross) > SAME_DIR || dotp > 0) return "corner";
  return Math.abs(li - lo) < 1e-6 * Math.max(li, lo) ? "symmetric" : "smooth";
}

function pathToRing(p: paper.Path): PathRing {
  const anchors: Anchor[] = p.segments.map((s) => {
    const i: V2 | undefined = s.handleIn.isZero() ? undefined : [s.handleIn.x, s.handleIn.y];
    const o: V2 | undefined = s.handleOut.isZero() ? undefined : [s.handleOut.x, s.handleOut.y];
    return { p: [s.point.x, s.point.y], ...(i ? { in: i } : {}), ...(o ? { out: o } : {}), kind: kindOf(i, o) };
  });
  return { anchors, closed: p.closed };
}

/** A paper.js result as separate shapes: each outer ring with the holes directly inside it (even-odd nesting). */
export function fromPaper(item: paper.PathItem | null | undefined): ShapePath[] {
  if (!item) return [];
  const paths = (item instanceof scope().CompoundPath ? (item.children as paper.Path[]) : [item as paper.Path])
    .filter((p) => p.segments.length >= 2 && (!p.closed || Math.abs(p.area) > AREA_EPS));
  // nesting by a point ON each ring (a ring's interior point can fall inside its own hole)
  const depth = paths.map((p) => paths.filter((q) => q !== p && q.closed && q.contains(p.firstSegment.point)).length);
  const outers = paths.map((p, i) => ({ p, i })).filter(({ i }) => depth[i] % 2 === 0);
  return outers.map(({ p, i }) => ({
    outer: pathToRing(p),
    holes: paths.filter((q, j) => depth[j] === depth[i] + 1 && p.contains(q.firstSegment.point)).map(pathToRing),
  }));
}

export type BoolOp = "unite" | "minus" | "intersect" | "exclude";

/** Pathfinder on curves. minus = Illustrator's Minus Front: the first (back) shape minus all the others. */
export function boolean(op: BoolOp, shapes: readonly ShapePath[]): ShapePath[] {
  if (!shapes.length) return [];
  const items = shapes.map(toPaper);
  let acc = items[0];
  for (const it of items.slice(1)) {
    acc = op === "unite" ? acc.unite(it, { insert: false })
      : op === "minus" ? acc.subtract(it, { insert: false })
      : op === "intersect" ? acc.intersect(it, { insert: false })
      : acc.exclude(it, { insert: false });
  }
  return fromPaper(acc);
}

/**
 * Shape Builder regions: every non-empty piece covered by exactly the shapes in `mask` (bit i = shape i). With n
 * shapes there are at most 2^n - 1 pieces; the editor caps n (shape-builder.ts).
 */
export function regions(shapes: readonly ShapePath[]): Array<{ mask: number; shapes: ShapePath[] }> {
  const items = shapes.map(toPaper), out: Array<{ mask: number; shapes: ShapePath[] }> = [];
  for (let mask = 1; mask < 1 << items.length; mask++) {
    let acc: paper.PathItem | null = null;
    items.forEach((it, i) => { if (mask & (1 << i)) acc = acc ? acc.intersect(it, { insert: false }) : it; });
    for (let i = 0; i < items.length && areaAbs(acc) > AREA_EPS; i++)
      if (!(mask & (1 << i))) acc = (acc as paper.PathItem).subtract(items[i], { insert: false });
    const pieces = areaAbs(acc) > AREA_EPS ? fromPaper(acc) : [];
    if (pieces.length) out.push({ mask, shapes: pieces });
  }
  return out;
}

/** Union of several region pieces (Shape Builder merge). */
export const uniteAll = (shapes: readonly ShapePath[]) => boolean("unite", shapes);

/** The point of the ring nearest to q: which segment, where on it (0–1), and how far. */
export function nearest(r: PathRing, q: V2): { index: number; t: number; distance: number; point: V2 } | null {
  const path = ringToPath(r), loc = path.getNearestLocation(new (scope().Point)(q[0], q[1]));
  if (!loc) return null;
  return { index: loc.curve.index, t: loc.time, distance: loc.distance, point: [loc.point.x, loc.point.y] };
}

/** Add an anchor on segment `index` at `t` without changing the shape (the Pen's +). */
export function splitAt(r: PathRing, index: number, t: number): PathRing {
  const path = ringToPath(r), curve = path.curves[index];
  if (!curve || t <= 1e-6 || t >= 1 - 1e-6) return r;
  curve.divideAtTime(t);
  return pathToRing(path);
}

/** The filled region a round-capped, round-joined stroke of this width covers (the stroke is the shape). */
export function strokeOutline(r: PathRing, width: number): ShapePath[] {
  const out = PaperOffset.offsetStroke(ringToPath(r), width / 2, { cap: "round", join: "round", insert: false });
  return fromPaper(out as paper.PathItem);
}

export const areaOf = (s: ShapePath) => areaAbs(toPaper(s));
