import type { V3 } from "../src/model/geom";
import { dot3, iconSvg, shadeOf, type IconPoly } from "./icon-draw";

/**
 * The Align panel's icons, drawn in 3D with the current view's own projection:
 * small solid grey boxes (each side its own shade: top lightest), and a translucent blue plane where they line up. For "space", three boxes with
 * equal gaps marked in blue. Each icon is an SVG string; `screen` gives where one unit along X, Y and Z lands on screen
 * and `toward` points at the viewer (to tell which box faces show and which box is in front).
 */
export type IconKind = "min" | "mid" | "max" | "dist";
export type Box = { lo: V3; hi: V3 };

const LONG = 3, SHORT = 1.8, W = 1, GAP = 0.5;

export function alignIcon(kind: IconKind, a: 0 | 1 | 2, screen: ReadonlyArray<[number, number]>, toward: V3): string {
  // the two other axes: b sets the boxes side by side (the one seen best on screen, so they never hide each other),
  // c is their small third size
  const [p, q] = ([0, 1, 2] as const).filter((i) => i !== a), len = (i: number) => Math.hypot(...screen[i]);
  const b = len(q) > len(p) + 1e-6 ? q : p, c = 3 - a - b;
  const pt = (along: number, side: number, up: number): V3 => { const p: V3 = [0, 0, 0]; p[a] = along; p[b] = side; p[c] = up; return p; };
  const box = (a0: number, a1: number, s0: number): Box => ({ lo: pt(a0, s0, 0), hi: pt(a1, s0 + W, W) });
  let boxes: Box[] = [], plane: V3[] = [], ticks: Array<[V3, V3]> = [];
  if (kind === "dist") {
    const sizes = [0.8, 1.4, 0.8];
    let x = 0;
    boxes = sizes.map((s) => { const bx = box(x, x + s, 0); x += s + GAP * 2; return bx; });
    ticks = boxes.slice(1).map((bx, i) => [pt(boxes[i].hi[a] + 0.12, W / 2, W + 0.15), pt(bx.lo[a] - 0.12, W / 2, W + 0.15)]);
  } else {
    // a long and a short box side by side, lined up at their start, centre or end
    const at = kind === "min" ? 0 : kind === "mid" ? LONG / 2 : LONG;
    const s0 = kind === "min" ? 0 : kind === "mid" ? (LONG - SHORT) / 2 : LONG - SHORT;
    boxes = [box(0, LONG, 0), box(s0, s0 + SHORT, W + GAP)];
    const e = 0.35;
    plane = [pt(at, -e, -e), pt(at, 2 * W + GAP + e, -e), pt(at, 2 * W + GAP + e, W + e), pt(at, -e, W + e)];
  }
  // far boxes first, each drawn by the faces turned to the viewer, shaded by which way the face points; the blue
  // plane takes its place among the boxes by depth, like a thin sheet, so nearer boxes cover it
  const centre = (bx: Box): V3 => [0, 1, 2].map((i) => (bx.lo[i] + bx.hi[i]) / 2) as V3;
  const items: Array<{ depth: number; polys: IconPoly[] }> = boxes.map((bx) => ({
    depth: dot3(centre(bx), toward),
    polys: faces(bx).filter((f) => dot3(f.n, toward) > 1e-6).map((f) => ({ ps: f.ps, cls: shadeOf(f.n) })),
  }));
  if (plane.length) {
    const mid = plane.reduce((m, p) => [m[0] + p[0] / 4, m[1] + p[1] / 4, m[2] + p[2] / 4] as V3, [0, 0, 0] as V3);
    items.push({ depth: dot3(mid, toward), polys: [{ ps: plane, cls: "ic-plane" }] });
  }
  const fills = items.sort((p, q) => p.depth - q.depth).flatMap((it) => it.polys);
  return iconSvg(fills, ticks.map(([p, q]) => ({ ps: [p, q], cls: "ic-line", open: true })), screen);
}

/** Just boxes, far to near, in the panels' solid grey (the Repeat icons). */
export function boxesIcon(boxes: readonly Box[], screen: ReadonlyArray<[number, number]>, toward: V3): string {
  const centre = (bx: Box): V3 => [0, 1, 2].map((i) => (bx.lo[i] + bx.hi[i]) / 2) as V3;
  const fills = [...boxes].sort((p, q) => dot3(centre(p), toward) - dot3(centre(q), toward))
    .flatMap((bx) => faces(bx).filter((f) => dot3(f.n, toward) > 1e-6).map((f) => ({ ps: f.ps, cls: shadeOf(f.n) })));
  return iconSvg(fills, [], screen);
}

const corners = (bx: Box): V3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? bx.hi[0] : bx.lo[0], i & 2 ? bx.hi[1] : bx.lo[1], i & 4 ? bx.hi[2] : bx.lo[2]] as V3);
/** A box's six faces, each with its outward normal. */
function faces(bx: Box): Array<{ n: V3; ps: V3[] }> {
  const c = corners(bx);
  return [
    { n: [-1, 0, 0], ps: [c[0], c[2], c[6], c[4]] }, { n: [1, 0, 0], ps: [c[1], c[3], c[7], c[5]] },
    { n: [0, -1, 0], ps: [c[0], c[1], c[5], c[4]] }, { n: [0, 1, 0], ps: [c[2], c[3], c[7], c[6]] },
    { n: [0, 0, -1], ps: [c[0], c[1], c[3], c[2]] }, { n: [0, 0, 1], ps: [c[4], c[5], c[7], c[6]] },
  ];
}
