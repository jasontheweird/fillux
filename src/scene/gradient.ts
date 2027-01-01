import { cleanFill, tones, type Tone } from "./fill-paint";

/**
 * Gradient fills: a linear gradient across each face, its stops shaded by the face's tone so a solid
 * keeps its lid / left / right light. `angle` in degrees, 0 = left to right, 90 = bottom to top (Illustrator's sense);
 * stops `at` 0..1. Drawn in each face's own box (objectBoundingBox), which Figma imports as a gradient fill.
 */
export type GradientStop = { at: number; color: string };
/** `line`: its two ends set by hand (x1, y1, x2, y2 in the box, 0..1 each way, y down; may reach past it) in place of the angle's.
 * `grain`: a spray (spray.ts), its colours broken up into grains this wide, in world units. */
export type Gradient = { angle: number; stops: GradientStop[]; line?: [number, number, number, number]; grain?: number };

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** A usable gradient (two or more valid stops, sorted, angle in -360..360), or null. */
export function cleanGradient(g: unknown): Gradient | null {
  if (!g || typeof g !== "object") return null;
  const { angle, stops, line, grain } = g as { angle?: unknown; stops?: unknown; line?: unknown; grain?: unknown };
  if (!Array.isArray(stops)) return null;
  const ok = stops
    .filter((s): s is GradientStop => !!s && typeof s === "object" && cleanFill((s as GradientStop).color, "") !== "")
    .map((s) => ({ at: r3(clamp01(Number(s.at))), color: cleanFill(s.color) }))
    .sort((a, b) => a.at - b.at);
  if (ok.length < 2) return null;
  const a = Number(angle);
  return { angle: Number.isFinite(a) ? ((a % 360) + 360) % 360 : 0, stops: ok, ...(Array.isArray(line) && line.length === 4 && line.every(Number.isFinite) ? { line: line.map(r3) as [number, number, number, number] } : {}), ...(typeof grain === "number" && grain > 0 && Number.isFinite(grain) ? { grain } : {}) };
}

/** The gradient as seen on a face of this tone: every stop darkened the way a solid colour would be. */
export const toneGradient = (g: Gradient, tone: Tone): Gradient => ({ ...g, stops: g.stops.map((s) => ({ at: s.at, color: tones(s.color)[tone] })) });

const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const hex = (c: number[]) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();

/** The colour at `t` along the gradient (a new stop placed there takes it). */
export function colourAt(g: Gradient, t: number): string {
  const s = g.stops, x = clamp01(t);
  if (x <= s[0].at) return s[0].color;
  if (x >= s[s.length - 1].at) return s[s.length - 1].color;
  const i = s.findIndex((q) => q.at >= x), a = s[i - 1], b = s[i], k = (x - a.at) / (b.at - a.at || 1);
  const ca = rgb(a.color), cb = rgb(b.color);
  return hex(ca.map((v, j) => v + (cb[j] - v) * k));
}

/** The gradient's two ends in a face's box (0..1), screen y down: 0° runs left to right, 90° bottom to top. */
export function gradientEnds({ angle, line }: Pick<Gradient, "angle" | "line">): [number, number, number, number] {
  if (line) return line;
  const a = (angle * Math.PI) / 180, dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
  return [r3(0.5 - dx), r3(0.5 + dy), r3(0.5 + dx), r3(0.5 - dy)];
}

/**
 * An SVG <linearGradient> for the gradient, by id. `box` ([x0, y0, x1, y1] on screen): the whole object's box, so the
 * gradient runs on across its faces without a step at their seams; without it, each face's own box. The text goes into the
 * page as markup, so only numbers and #RRGGBB colours are ever written.
 */
export function gradientDef(id: string, g: Gradient, box?: readonly [number, number, number, number]): string {
  const [u1, v1, u2, v2] = gradientEnds(g);
  const at = (u: number, v: number) => (box ? [box[0] + u * (box[2] - box[0]), box[1] + v * (box[3] - box[1])].map((n) => Math.round(n * 100) / 100) : [u, v]).map((n) => Number(n) || 0);
  const [x1, y1] = at(u1, v1), [x2, y2] = at(u2, v2);
  return `<linearGradient id="${id}"${box ? ' gradientUnits="userSpaceOnUse"' : ""} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">` +
    g.stops.map((s) => `<stop offset="${clamp01(Number(s.at))}" stop-color="${cleanFill(s.color)}"/>`).join("") + `</linearGradient>`;
}

/** The gradient as CSS (the Fill box's bar and preset swatches), always left to right. */
export const gradientCss = (g: Gradient) => `linear-gradient(90deg, ${g.stops.map((s) => `${s.color} ${Math.round(s.at * 100)}%`).join(", ")})`;

/** Ready-made gradients: soft, bright blends. */
export const GRADIENT_PRESETS: readonly Gradient[] = [
  { angle: 60, stops: [{ at: 0, color: "#FF7A45" }, { at: 0.5, color: "#C9A8FF" }, { at: 1, color: "#3D6BFF" }] },
  { angle: 0, stops: [{ at: 0, color: "#12E0FF" }, { at: 1, color: "#3D6BFF" }] },
  { angle: 45, stops: [{ at: 0, color: "#7EE05A" }, { at: 0.5, color: "#8E7BFF" }, { at: 1, color: "#3D6BFF" }] },
  { angle: 60, stops: [{ at: 0, color: "#EEF26A" }, { at: 0.5, color: "#8E7BFF" }, { at: 1, color: "#3D6BFF" }] },
  { angle: 90, stops: [{ at: 0, color: "#FF5C8A" }, { at: 1, color: "#FFC24D" }] },
  { angle: 30, stops: [{ at: 0, color: "#00C785" }, { at: 1, color: "#12E0FF" }] },
];
