import { cleanFill } from "../src/scene/fill-paint";

/**
 * The Fill box's saved colours: black and white are always there; the user adds a picked colour with "+" and removes
 * one with a right-click. Kept in this browser (localStorage), shared by every object.
 */
export const FIXED_COLORS = ["#000000", "#FFFFFF"] as const;
export const SAVED_KEY = "fillux-saved-colors";
const MAX_SAVED = 18;

/** A clean list: #RRGGBB only, no repeats, never black or white (they are fixed), at most MAX_SAVED. */
export function cleanSaved(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const c of list) {
    const hex = cleanFill(c, "");
    if (hex && !(FIXED_COLORS as readonly string[]).includes(hex) && !out.includes(hex)) out.push(hex);
  }
  return out.slice(0, MAX_SAVED);
}

/** The newest saved colour goes last, after the ones already there; one already saved is not added twice. */
export const addSaved = (list: readonly string[], hex: string): string[] => cleanSaved([...list, hex]);
export const removeSaved = (list: readonly string[], hex: string): string[] => list.filter((c) => c !== cleanFill(hex, ""));

export function loadSaved(store: Pick<Storage, "getItem"> | undefined): string[] {
  try { return cleanSaved(JSON.parse(store?.getItem(SAVED_KEY) ?? "[]")); } catch { return []; }
}
export function storeSaved(store: Pick<Storage, "setItem"> | undefined, list: readonly string[]): void {
  try { store?.setItem(SAVED_KEY, JSON.stringify(list)); } catch { /* private mode: the list lasts this visit only */ }
}
