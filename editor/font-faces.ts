import type { FontFace } from "./text";

/** Typefaces and their weights for the Type box. */
export const faceName = (f: FontFace) => `${f.family} ${f.style}`;
export const familiesOf = (faces: readonly FontFace[]): string[] => [...new Set(faces.map((f) => f.family))];

const WEIGHTS: Array<[RegExp, number]> = [
  [/hairline|thin/, 100], [/(extra|ultra) ?light/, 200], [/light/, 300], [/medium/, 500], [/(semi|demi) ?bold/, 600],
  [/(extra|ultra) ?bold/, 800], [/(extra|ultra) ?black/, 950], [/bold/, 700], [/black|heavy/, 900], [/book/, 380],
];
const spaced = (style: string) => style.toLowerCase().replace(/-/g, " ");
const weightOf = (style: string) => WEIGHTS.find(([re]) => re.test(spaced(style)))?.[1] ?? 400;
const slanted = (style: string) => /italic|oblique/.test(spaced(style));

/** Styles upright first, then italic, each light to heavy. */
export const byWeight = (styles: readonly string[]): string[] =>
  [...new Set(styles)].sort((a, b) => Number(slanted(a)) - Number(slanted(b)) || weightOf(a) - weightOf(b) || a.localeCompare(b));
/** The style to keep when the typeface changes: the same one, or the nearest in weight (upright stays upright). */
export function sameStyle(styles: readonly string[], now: string): string | undefined {
  if (styles.includes(now)) return now;
  const off = (s: string) => Math.abs(weightOf(s) - weightOf(now)) + (slanted(s) === slanted(now) ? 0 : 1000);
  return byWeight(styles).reduce<string | undefined>((best, s) => (best === undefined || off(s) < off(best) ? s : best), undefined);
}
