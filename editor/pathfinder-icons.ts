import polygonClipping from "polygon-clipping";
import type { V3 } from "../src/model/geom";
import { dot3, iconSvg, shadeOf, type IconPoly } from "./icon-draw";

/**
 * The Shapes section's icons in 3D, in the same style as the Align icons: two overlapping blocks,
 * and what Merge, Cut, Overlap or Exclude leaves of them, as solid grey; the blocks' outlines dashed where a part goes
 * away. Shape Builder: the two merged, with a blue stroke dragged across them.
 */
export type PathKind = "unite" | "minus" | "intersect" | "exclude" | "builder";

const A: Array<[number, number]> = [[0, 0], [2, 0], [2, 2], [0, 2]], B: Array<[number, number]> = [[1.2, -1], [3.2, -1], [3.2, 1], [1.2, 1]], H = 1.2;

export function pathIcon(kind: PathKind, screen: ReadonlyArray<[number, number]>, toward: V3): string {
  const a = [[...A, A[0]]] as polygonClipping.Polygon, b = [[...B, B[0]]] as polygonClipping.Polygon;
  const res = kind === "minus" ? polygonClipping.difference(a, b) : kind === "intersect" ? polygonClipping.intersection(a, b)
    : kind === "exclude" ? polygonClipping.xor(a, b) : polygonClipping.union(a, b);
  // each piece: its outer ring (counter-clockwise, closing point dropped), drawn far to near as sides then top
  const pieces = res.map((poly) => poly[0].slice(0, -1) as Array<[number, number]>);
  const at = (p: [number, number], z: number): V3 => [p[0], p[1], z];
  const depth = (ring: Array<[number, number]>) => dot3([ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length, H / 2], toward);
  const fills: IconPoly[] = [...pieces].sort((p, q) => depth(p) - depth(q)).flatMap((ring) => {
    const sides = ring.map((p, i) => {
      const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, n: V3 = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l, 0];
      return { n, ps: [at(p, 0), at(q, 0), at(q, H), at(p, H)], d: dot3([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, H / 2], toward) };
    }).filter((f) => dot3(f.n, toward) > 1e-6).sort((p, q) => p.d - q.d).map((f) => ({ ps: f.ps, cls: shadeOf(f.n) }));
    const top: V3 = [0, 0, 1];
    return dot3(top, toward) > 1e-6 ? [...sides, { ps: ring.map((p) => at(p, H)), cls: shadeOf(top) }] : sides;
  });
  const strokes: IconPoly[] = kind === "builder"
    ? [{ ps: [[0.5, 1.4, H], [1.6, 0.5, H], [2.8, -0.5, H]], cls: "ic-drag", open: true }]
    : kind === "unite" ? [] : [A, B].map((r) => ({ ps: r.map((p) => at(p, H)), cls: "ic-ghost" }));
  return iconSvg(fills, strokes, screen);
}

/**
 * Flat 2D icons, Illustrator style, for the views that look straight at the drawing:
 * seen from the front, the 3D icons above showed only the blocks' front faces, thin bars that said nothing. Here the
 * same two squares are drawn flat: what each operation leaves in solid grey, the original outlines dashed where a part
 * goes away; Shape Builder is the two merged with the blue drag across them; Divide is the three pieces pulled apart.
 */
export type FlatKind = PathKind | "divide";

const FLAT = { size: 24, pad: 1.5, px: 30, gap: 0.22 } as const;

export function flatPathIcon(kind: FlatKind): string {
  const a = [[...A, A[0]]] as polygonClipping.Polygon, b = [[...B, B[0]]] as polygonClipping.Polygon;
  const pieces: Array<{ rings: polygonClipping.MultiPolygon; shift: [number, number] }> = kind === "divide"
    ? [{ rings: polygonClipping.difference(a, b), shift: [-FLAT.gap, FLAT.gap] }, { rings: polygonClipping.intersection(a, b), shift: [0, 0] },
      { rings: polygonClipping.difference(b, a), shift: [FLAT.gap, -FLAT.gap] }]
    : [{ rings: kind === "minus" ? polygonClipping.difference(a, b) : kind === "intersect" ? polygonClipping.intersection(a, b)
      : kind === "exclude" ? polygonClipping.xor(a, b) : polygonClipping.union(a, b), shift: [0, 0] }];
  // the two squares span x 0…3.2, y -1…2 (B up and to the right, as Illustrator draws the front shape)
  const x0 = -FLAT.gap, y0 = -1 - FLAT.gap, w = 3.2 + 2 * FLAT.gap, h = 3 + 2 * FLAT.gap;
  const k = (FLAT.size - 2 * FLAT.pad) / Math.max(w, h), ox = (FLAT.size - w * k) / 2, oy = (FLAT.size - h * k) / 2;
  const pt = (p: readonly number[], s: readonly number[] = [0, 0]) => `${((p[0] + s[0] - x0) * k + ox).toFixed(2)} ${((p[1] + s[1] - y0) * k + oy).toFixed(2)}`;
  const ring = (r: readonly (readonly number[])[], s?: readonly number[]) => `M${r.map((p) => pt(p, s)).join("L")}Z`;
  const fills = pieces.map(({ rings, shift }) => `<path class="ic-flat" fill-rule="evenodd" d="${rings.flatMap((poly) => poly.map((r) => ring(r.slice(0, -1), shift))).join("")}"/>`);
  const ghosts = kind === "unite" || kind === "builder" || kind === "divide" ? [] : [A, B].map((r) => `<path class="ic-ghost" d="${ring(r)}"/>`);
  const drag = kind === "builder" ? [`<path class="ic-drag" d="M${pt([0.5, 1.4])}L${pt([1.6, 0.5])}L${pt([2.8, -0.5])}"/>`] : [];
  return `<svg viewBox="0 0 ${FLAT.size} ${FLAT.size}" width="${FLAT.px}" height="${FLAT.px}" aria-hidden="true">${[...fills, ...ghosts, ...drag].join("")}</svg>`;
}
