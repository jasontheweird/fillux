/**
 * Colour conversions for the Fill box's colour picker (color-picker.ts), as in Illustrator's Color Picker:
 * HSB (hue 0–360°, saturation and brightness 0–100 %), RGB (0–255 each) and #RRGGBB hex.
 */
export type Rgb = { r: number; g: number; b: number };
export type Hsb = { h: number; s: number; b: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

export function hsbToRgb({ h, s, b }: Hsb): Rgb {
  const hh = ((clamp(h, 0, 360) % 360) + 360) % 360, ss = clamp(s, 0, 100) / 100, vv = clamp(b, 0, 100) / 100;
  const f = (n: number) => { const k = (n + hh / 60) % 6; return vv - vv * ss * Math.max(0, Math.min(k, 4 - k, 1)); };
  return { r: Math.round(f(5) * 255), g: Math.round(f(3) * 255), b: Math.round(f(1) * 255) };
}

/** HSB of an RGB colour. A grey has no hue of its own: `keepHue` is kept then (so the picker's hue strip stays put). */
export function rgbToHsb({ r, g, b }: Rgb, keepHue = 0): Hsb {
  const R = clamp(r, 0, 255) / 255, G = clamp(g, 0, 255) / 255, B = clamp(b, 0, 255) / 255;
  const max = Math.max(R, G, B), d = max - Math.min(R, G, B);
  let h = keepHue;
  if (d > 0) {
    h = max === R ? 60 * (((G - B) / d) % 6) : max === G ? 60 * ((B - R) / d + 2) : 60 * ((R - G) / d + 4);
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : (d / max) * 100, b: max * 100 };
}

const HEX6 = /^#?([0-9a-f]{6})$/i, HEX3 = /^#?([0-9a-f]{3})$/i;

/** #RRGGBB (upper case, like the palette) from text such as "ff6d00", "#F60" or "#ff6d00"; null when it is not hex. */
export function parseHex(text: string): string | null {
  const t = text.trim();
  const six = t.match(HEX6)?.[1] ?? t.match(HEX3)?.[1]?.split("").map((c) => c + c).join("");
  return six ? `#${six.toUpperCase()}` : null;
}

export function hexToRgb(hex: string): Rgb | null {
  const h = parseHex(hex);
  if (!h) return null;
  const n = parseInt(h.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export const rgbToHex = ({ r, g, b }: Rgb): string =>
  "#" + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("").toUpperCase();

/** A colour the way a browser reports it ("#ff6d00", "rgb(255, 109, 0)", "rgba(…)") as #RRGGBB; null otherwise. */
export function cssToHex(css: string): string | null {
  const hex = parseHex(css);
  if (hex) return hex;
  const m = css.match(/^rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/i);
  return m ? rgbToHex({ r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) }) : null;
}
