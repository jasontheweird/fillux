import opentype from "opentype.js";
import { inPolygon, type Profile, type V2 } from "../src/model/geom";

/**
 * Type: text in a font the user already has, never a font packed into the tool or the file. In Figma
 * the fonts are Figma's own list and Figma draws the glyphs (figma-plugin fonts.ts); in a browser they are the fonts
 * installed on the computer (Local Font Access, Chrome). The glyphs become outlines the rest of the builder treats as a
 * flat shape; the words, font and size stay on the shape so it can be edited again.
 */
export type TextInfo = {
  content: string; font: string; size: number;
  /** Which way it reads on its plane: x along `u` times a, up along `v` times b (left to right, upright on screen). */
  axes?: [number, number];
  /** Its box as laid out, px (text-box.ts); an area text's own size; sideways scale. */
  box?: { w: number; h: number }; area?: { w: number; h: number }; stretch?: number;
};
/** A text drawn: SVG path data in px, y down, to be moved by dx, dy; the laid-out width and height. */
export type Outline = { paths: string[]; dx: number; dy: number; w: number; h: number };
export const contoursOf = (o: Outline): V2[][] => o.paths.flatMap((d) => contoursOfPath(d)).map((c) => c.map(([x, y]) => [x + o.dx, y + o.dy] as V2));

/** One font: its typeface and its style (weight, italic). A text keeps them as one name, "Inter Bold". */
export type FontFace = { family: string; style: string };

/** Where fonts and glyph outlines come from. Outlines: px, y down, the first line's top at 0; `wrap`: the width lines break at. */
export type FontSource = {
  list(): Promise<FontFace[]>;
  outline(font: string, content: string, sizePx: number, wrap?: number): Promise<Outline | { error: string }>;
};

const CURVE_STEPS = 8;           // straight pieces per curve of a glyph
const LINE_HEIGHT = 1.2;

const area = (r: readonly V2[]) => r.reduce((t, p, i) => { const q = r[(i + 1) % r.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
/** Outlines sorted into shapes: a contour inside an odd number of others is a hole of the one just around it. */
export function profilesOf(contours: V2[][]): Profile[] {
  const rings = contours.filter((r) => r.length >= 3 && Math.abs(area(r)) > 1e-9);
  const around = rings.map((r, i) => rings.filter((o, j) => j !== i && Math.abs(area(o)) > Math.abs(area(r)) && inPolygon(o, r[0])));
  return rings.flatMap((o, i) => (around[i].length % 2 ? [] : [{
    outer: o,
    holes: rings.filter((_, k) => around[k].length === around[i].length + 1 && around[k].includes(o)),
  }]));
}

/** Contours from SVG path data (M L H V Q C Z, absolute, as Figma's vector paths and opentype write them). */
export function contoursOfPath(d: string): V2[][] {
  const out: V2[][] = [], tok = d.match(/[MLHVQCZmlhvqcz]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  let cur: V2[] = [], at: V2 = [0, 0], i = 0, cmd = "";
  const num = () => Number(tok[i++]);
  const close = () => { if (cur.length > 1 && Math.hypot(cur[0][0] - cur[cur.length - 1][0], cur[0][1] - cur[cur.length - 1][1]) < 1e-9) cur.pop(); if (cur.length >= 3) out.push(cur); cur = []; };
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i])) cmd = tok[i++].toUpperCase();
    if (cmd === "Z") { close(); continue; }
    if (cmd === "M") { close(); at = [num(), num()]; cur = [at]; cmd = "L"; }
    else if (cmd === "L") { at = [num(), num()]; cur.push(at); }
    else if (cmd === "H") { at = [num(), at[1]]; cur.push(at); }
    else if (cmd === "V") { at = [at[0], num()]; cur.push(at); }
    else if (cmd === "Q") {
      const x1 = num(), y1 = num(), x = num(), y = num(), p0 = at;
      for (let k = 1; k <= CURVE_STEPS; k++) { const t = k / CURVE_STEPS, s = 1 - t; cur.push([s * s * p0[0] + 2 * s * t * x1 + t * t * x, s * s * p0[1] + 2 * s * t * y1 + t * t * y]); }
      at = [x, y];
    } else if (cmd === "C") {
      const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x = num(), y = num(), p0 = at;
      for (let k = 1; k <= CURVE_STEPS; k++) { const t = k / CURVE_STEPS, s = 1 - t; cur.push([s ** 3 * p0[0] + 3 * s * s * t * x1 + 3 * s * t * t * x2 + t ** 3 * x, s ** 3 * p0[1] + 3 * s * s * t * y1 + 3 * s * t * t * y2 + t ** 3 * y]); }
      at = [x, y];
    } else i++;                                                               // an unknown command: skip its numbers
  }
  close();
  return out;
}

/** Glyph outlines (px, y down) as shapes in plane units (x right, y up). */
export const glyphProfiles = (contours: V2[][], pxPerUnit: number): Profile[] =>
  profilesOf(contours.map((r) => r.map(([x, y]) => [x / pxPerUnit, -y / pxPerUnit] as V2)));

/** Outlines of text in an opentype font: lines `LINE_HEIGHT` apart, the first line's top at 0. */
export function opentypeOutline(font: opentype.Font, content: string, sizePx: number, wrap?: number): Outline {
  const ascent = (font.ascender / font.unitsPerEm) * sizePx, wide = (s: string) => (s ? font.getAdvanceWidth(s, sizePx) : 0);
  const lines = wrap === undefined ? content.split("\n") : wrapLines(content, wrap, wide);
  return { paths: lines.flatMap((line, i) => (line.trim() ? [font.getPath(line, 0, ascent + i * sizePx * LINE_HEIGHT, sizePx).toPathData(3)] : [])), dx: 0, dy: 0,
    w: Math.max(0, ...lines.map(wide)), h: lines.length * sizePx * LINE_HEIGHT };
}
/** Lines no wider than `max`: broken at spaces, a word longer than a line where it must. */
export function wrapLines(content: string, max: number, wide: (s: string) => number): string[] {
  return content.split("\n").flatMap((para) => {
    const out: string[] = [];
    let line = "";
    for (const word of para.split(/(?<= )/)) {
      if (line && wide((line + word).trimEnd()) > max) { out.push(line); line = ""; }
      line += word;
      while (wide(line.trimEnd()) > max && [...line.trimEnd()].length > 1) {
        const signs = [...line];
        let n = signs.length - 1;
        while (n > 1 && wide(signs.slice(0, n).join("")) > max) n--;
        out.push(signs.slice(0, n).join("")); line = signs.slice(n).join("");
      }
    }
    return [...out, line];
  });
}

/* ---------- the computer's fonts (browsers with Local Font Access) ---------- */
type LocalFont = { family: string; style: string; fullName: string; blob: () => Promise<Blob> };
const parsed = new Map<string, opentype.Font>();
let local: Map<string, LocalFont> | null = null;
async function localFonts(): Promise<Map<string, LocalFont>> {
  if (local) return local;
  const q = (globalThis as { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts;
  const all = new Map((q ? await q() : []).map((f) => [`${f.family} ${f.style}`, f] as const));
  if (all.size) local = all;                                     // none (access refused): asked again next time, it may be given later
  return all;
}
export const localSource: FontSource = {
  async list() {
    try { return [...(await localFonts()).values()].map(({ family, style }) => ({ family, style })); } catch { return []; }
  },
  async outline(font, content, sizePx, wrap) {
    let f = parsed.get(font);
    if (!f) {
      const lf = (await localFonts()).get(font);
      if (!lf) return { error: `${font} is not on this computer` };
      try { f = opentype.parse(await (await lf.blob()).arrayBuffer()); } catch { return { error: `${font} cannot be read (a font format this does not read)` }; }
      parsed.set(font, f);
    }
    return opentypeOutline(f, content, sizePx, wrap);
  },
};

let source: FontSource = localSource;
/** Where fonts come from (the Figma plugin sets Figma's own). */
export const setFontSource = (s: FontSource) => { source = s; };
export const fontSource = () => source;
