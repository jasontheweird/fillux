/**
 * The colours of filled solids: a few named ones to start from, and how dark a solid's sides are. A side wall takes its
 * own colour's darker step where one is set by hand (SHADE); black stays black; any other colour is ~22 % darker in the
 * same hue.
 *
 * Face tones (flat tones, the top the lightest, light from the upper left):
 *   top / front = the token, left = the shade pair, right / bottom = one shade darker again.
 * (Halfway tones read flat: orange's measured shade is only ~12 % darker, so the lid and the left side merged.)
 */
export const TOKENS = {
  ink: "#000000", paper: "#FFFFFF", grey: "#D9D9D9", mint: "#00C785", orange: "#FF6D00", red: "#E53E28",
  violet: "#8C4AF3", blue: "#4089ED", sky: "#64B0C6", yellow: "#FFDE23",
} as const;
export type TokenName = keyof typeof TOKENS;

export const SHADE: Readonly<Record<string, string>> = {
  "#639CFF": "#4E8DFA", "#A1C5FF": "#639CFF", "#FF6D00": "#E05900", "#FFFFFF": "#B6B4B1", "#D9D9D9": "#A6A6A6", "#000000": "#000000",
};
const DARKER = 0.78;
const HEX = /^#[0-9A-F]{6}$/;

const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const toHex = (c: number[]) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();

/** The colour of a part's side wall. */
export function sideTone(fill: string): string {
  const f = String(fill).toUpperCase();
  if (SHADE[f]) return SHADE[f];
  if (!HEX.test(f)) return fill;
  return toHex(rgb(f).map((v) => v * DARKER));
}

export type Tone = "top" | "front" | "left" | "right" | "bottom";
export type Tones = Record<Tone, string>;

/** Any #RRGGBB colour passes (the Fill box has a colour picker); anything else becomes the fallback. */
export function cleanFill(fill: unknown, fallback: string = TOKENS.orange): string {
  const f = String(fill ?? "").toUpperCase();
  return HEX.test(f) ? f : fallback;
}

export function tones(token: string): Tones {
  const top = cleanFill(token), shade = sideTone(top), deep = toHex(rgb(shade).map((v) => v * DARKER));
  return { top, front: top, left: shade, right: deep, bottom: deep };
}

/** the offset copy is black on light grounds, white on dark ones. */
export const shadowColour = (darkGround: boolean) => (darkGround ? TOKENS.paper : TOKENS.ink);
