/**
 * Type in the plugin, Figma's side: the fonts are the ones Figma can use (its own and the computer's,
 * through Figma's font helper), never a font packed into the plugin. Figma draws the glyphs: a text node is made, turned
 * into a vector, its outlines read and the node removed again.
 */
const byName = new Map<string, FontName>();

export async function fontList(): Promise<FontName[]> {
  if (!byName.size) for (const f of await figma.listAvailableFontsAsync()) byName.set(`${f.fontName.family} ${f.fontName.style}`, f.fontName);
  return [...byName.values()].map(({ family, style }) => ({ family, style }));
}

/** The outlines (SVG path data, px, y down, the text's top left at 0, 0) of `content` set in `font` at `size` px, its lines broken at `wrap` px when given. */
export async function outline(font: string, content: string, size: number, wrap?: number): Promise<{ paths: string[]; dx: number; dy: number; w: number; h: number } | { error: string }> {
  if (!byName.size) await fontList();
  const fn = byName.get(font);
  if (!fn) return { error: `Figma has no font called ${font}` };
  if (!content.trim()) return { paths: [], dx: 0, dy: 0, w: 0, h: size * 1.2 * content.split("\n").length };
  try { await figma.loadFontAsync(fn); } catch { return { error: `Figma could not load ${font}` }; }
  const t = figma.createText();
  try {
    t.fontName = fn; t.fontSize = size; t.lineHeight = { unit: "PERCENT", value: 120 }; t.characters = content;
    if (wrap !== undefined) { t.textAutoResize = "HEIGHT"; t.resize(Math.max(1, wrap), t.height); }   // an area: Figma breaks the lines
    t.x = 0; t.y = 0;
    const w = t.width, h = t.height;
    const v = figma.flatten([t]);
    const out = { paths: v.vectorPaths.map((p) => p.data), dx: v.x, dy: v.y, w, h };
    v.remove();
    return out;
  } catch (e) {
    if (!t.removed) t.remove();
    return { error: `Figma could not draw that text (${e instanceof Error ? e.message : String(e)})` };
  }
}
