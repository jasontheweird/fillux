import type { MultiPolygon, Pair } from "polygon-clipping";
import { artKey, artOf, cleanArt, type Art } from "../src/scene/pattern-art";
import { flatten, type PathRing, type ShapePath } from "./bezier";
import { strokeOutline } from "./path-ops";
import { applyMat, IDENTITY, nestRings, parsePathRings, parseTransform, pointsPath, shapePath, times, type Mat } from "./svg-import";

/**
 * The user's own pattern out of an SVG: a file, or what is selected in Figma. Its viewBox is one
 * repeat. Fills and strokes are read with their colours (attributes, style="" and .class rules, as Illustrator writes
 * them); a gradient counts as its first colour; pictures, live text and masks are left out.
 */
const SKIP = new Set(["defs", "clipPath", "mask", "symbol", "pattern", "marker", "style", "script", "title", "desc", "metadata", "text", "image", "use", "foreignObject", "linearGradient", "radialGradient"]);
const MAX_FILE = 2_000_000, FINE = 800;
type Ink = { fill: string; stroke: string; width: number };

/** Any CSS colour as #RRGGBB (the browser reads it), or null when it paints nothing. */
function hexOf(css: string): string | null {
  if (!css || css === "none" || css === "transparent") return null;
  if (/^currentcolor$/i.test(css.trim())) return "#000000";                    // icons: whatever the page writes in
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = "#010203"; c.fillStyle = css;
  if (c.fillStyle === "#010203" && css.trim().toLowerCase() !== "#010203") return null;
  return /^#[0-9a-f]{6}$/i.test(String(c.fillStyle)) ? String(c.fillStyle).toUpperCase() : "#" + (String(c.fillStyle).match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function patternFromSvg(text: string, name: string): { art: Art; width: number } | string {
  if (text.length > MAX_FILE) return "That file is too big for a pattern (2 MB at most).";
  const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  if (svg.localName !== "svg" || svg.querySelector("parsererror")) return "That is not an SVG drawing.";
  const box = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number), size = (a: string) => parseFloat(svg.getAttribute(a) ?? "");
  const [x0, y0, w, h] = box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0 ? box : [0, 0, size("width"), size("height")];
  if (!(w > 0 && h > 0)) return "That SVG does not say how large it is, so it cannot be repeated.";
  const rules = new Map<string, string>();
  for (const s of Array.from(svg.querySelectorAll("style"))) for (const [, who, what] of (s.textContent ?? "").matchAll(/([^{}]+)\{([^}]*)\}/g))
    for (const c of who.matchAll(/\.([\w-]+)/g)) rules.set(c[1], `${rules.get(c[1]) ?? ""};${what}`);
  const paint = (v: string): string => {
    const id = /url\(\s*["']?#([^"')]+)/.exec(v)?.[1];
    if (!id) return v;
    const stop = Array.from(svg.querySelectorAll("linearGradient, radialGradient")).find((g) => g.id === id)?.querySelector("stop");
    return stop?.getAttribute("stop-color") ?? /stop-color\s*:\s*([^;]+)/.exec(stop?.getAttribute("style") ?? "")?.[1] ?? "none";
  };
  const shapes: Array<{ color: string; shape: MultiPolygon }> = [], tol = Math.max(w, h) / FINE;
  const polygons = (ps: ShapePath[], m: Mat): MultiPolygon => {
    const grow = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    return ps.map((p) => [p.outer, ...p.holes].map((r) => flatten(r, tol / grow).map((q) => { const [x, y] = applyMat(m, q); return [x - x0, y - y0] as Pair; })).filter((r) => r.length > 2)).filter((p) => p.length);
  };
  const walk = (el: Element, m: Mat, from: Ink) => {
    if (SKIP.has(el.localName)) return;
    const css = `${(el.getAttribute("class") ?? "").split(/\s+/).map((c) => rules.get(c) ?? "").join(";")};${el.getAttribute("style") ?? ""}`;
    const get = (k: string) => [...css.matchAll(new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;]+)`, "g"))].at(-1)?.[1].trim() ?? el.getAttribute(k);
    if (get("display") === "none" || get("visibility") === "hidden" || Number(get("opacity") ?? 1) === 0) return;
    const ink: Ink = { fill: get("fill") ?? from.fill, stroke: get("stroke") ?? from.stroke, width: parseFloat(get("stroke-width") ?? "") >= 0 ? parseFloat(get("stroke-width")!) : from.width };
    const here = times(m, parseTransform(el.getAttribute("transform"))), num = (a: string) => parseFloat(el.getAttribute(a) ?? "0") || 0, tag = el.localName;
    const d = tag === "path" ? el.getAttribute("d") : tag === "polygon" ? pointsPath(el.getAttribute("points") ?? "") : tag === "polyline" ? pointsPath(el.getAttribute("points") ?? "")?.replace(/Z$/, "") ?? null
      : tag === "line" ? `M${num("x1")} ${num("y1")}L${num("x2")} ${num("y2")}` : shapePath(tag, num);
    if (d) {
      const rings = parsePathRings(d), fill = tag === "line" ? null : hexOf(paint(ink.fill)), line = ink.width > 0 ? hexOf(paint(ink.stroke)) : null;
      if (fill) { const shape = polygons(nestRings(rings.map((r): PathRing => ({ ...r, closed: true }))), here); if (shape.length) shapes.push({ color: fill, shape }); }
      if (line) { const shape = rings.flatMap((r) => polygons(strokeOutline(r, ink.width), here)); if (shape.length) shapes.push({ color: line, shape }); }
    }
    for (const c of Array.from(el.children)) walk(c, here, ink);
  };
  try { walk(svg, IDENTITY, { fill: "#000000", stroke: "none", width: 1 }); } catch { return "That SVG could not be read."; }
  const art = artOf(name, w, h, shapes);
  return typeof art === "string" ? art : { art, width: Math.abs(size("width")) > 0 && !/%/.test(svg.getAttribute("width") ?? "") ? size("width") : w };
}

/** The user's patterns, kept as the saved colours are (saved-colors.ts): the newest last, MAX_KEPT at most. */
export const PATTERNS_KEY = "fillux-patterns";
export const MAX_KEPT = 6;
export type KeptPattern = { art: Art; size: number };
export function loadPatterns(store: Pick<Storage, "getItem"> | undefined): KeptPattern[] {
  try {
    const list: unknown = JSON.parse(store?.getItem(PATTERNS_KEY) ?? "[]");
    return Array.isArray(list) ? list.flatMap((k: Partial<KeptPattern> | null) => { const art = cleanArt(k?.art); return art && typeof k?.size === "number" && k.size > 0 ? [{ art, size: k.size }] : []; }).slice(-MAX_KEPT) : [];
  } catch { return []; }
}
export function storePatterns(store: Pick<Storage, "setItem"> | undefined, list: readonly KeptPattern[]): void {
  try { store?.setItem(PATTERNS_KEY, JSON.stringify(list)); } catch { /* no room or private mode: they last this visit */ }
}
export const addPattern = (list: readonly KeptPattern[], k: KeptPattern): KeptPattern[] => [...list.filter((q) => artKey(q.art) !== artKey(k.art)), k].slice(-MAX_KEPT);
