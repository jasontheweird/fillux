import type { V3 } from "../src/model/geom";

/**
 * Shared drawing for the side panel's 3D icons: polygons in world space, projected with the current view (`screen`
 * gives where one unit along X, Y and Z lands on screen) and fitted into a small square icon. Fills are drawn in the
 * order given (far to near); strokes go on top.
 */
export type IconPoly = { ps: V3[]; cls: string; open?: boolean };

const SIZE = 24, PAD = 1.5, PX = 30;

export function iconSvg(fills: readonly IconPoly[], strokes: readonly IconPoly[], screen: ReadonlyArray<[number, number]>): string {
  const raw = (p: V3) => [0, 1].map((k) => p[0] * screen[0][k] + p[1] * screen[1][k] + p[2] * screen[2][k]) as [number, number];
  const all = [...fills, ...strokes].flatMap((f) => f.ps).map(raw);
  const x0 = Math.min(...all.map((q) => q[0])), x1 = Math.max(...all.map((q) => q[0])), y0 = Math.min(...all.map((q) => q[1])), y1 = Math.max(...all.map((q) => q[1]));
  const k = (SIZE - 2 * PAD) / Math.max(x1 - x0, y1 - y0, 1e-6), ox = (SIZE - (x1 - x0) * k) / 2 - x0 * k, oy = (SIZE - (y1 - y0) * k) / 2 - y0 * k;
  const S = (p: V3) => { const q = raw(p); return `${(q[0] * k + ox).toFixed(2)} ${(q[1] * k + oy).toFixed(2)}`; };
  const path = (f: IconPoly) => `<path class="${f.cls}" d="M${f.ps.map(S).join("L")}${f.open ? "" : "Z"}"/>`;
  return `<svg viewBox="0 0 ${SIZE} ${SIZE}" width="${PX}" height="${PX}" aria-hidden="true">${fills.map(path).join("")}${strokes.map(path).join("")}</svg>`;
}

export const dot3 = (u: V3, v: V3) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
/** The shade a face takes from the way it points: top lightest (n2), then X sides (n0), then Y sides (n1). */
export const shadeOf = (n: V3) => (Math.abs(n[2]) > 0.5 ? "ic-face n2" : Math.abs(n[0]) >= Math.abs(n[1]) ? "ic-face n0" : "ic-face n1");
