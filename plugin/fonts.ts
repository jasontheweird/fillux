import { setFontSource, type FontFace, type FontSource, type Outline } from "../editor/text";
import { toSandbox } from "./bridge";

/** Type in the plugin, the window's side: fonts and glyph outlines asked of Figma (fonts-sandbox.ts). */
type Reply = { type: "font-list"; fonts: FontFace[] } | ({ type: "outline"; id: number; error?: string } & Partial<Outline>);
let nextId = 1, fontsWait: ((f: FontFace[]) => void) | null = null, fontsAsked: Promise<FontFace[]> | null = null;
const waiting = new Map<number, (r: Reply & { type: "outline" }) => void>();

window.addEventListener("message", (e: MessageEvent) => {
  const m = (e.data as { pluginMessage?: Reply } | null)?.pluginMessage;
  // only answers (a request echoed back, as in a test page where the window is its own parent, is not one)
  if (m?.type === "font-list" && Array.isArray(m.fonts)) { fontsWait?.(m.fonts); fontsWait = null; }
  if (m?.type === "outline" && (Array.isArray(m.paths) || m.error)) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
});

export const figmaFonts: FontSource = {
  list: () => (fontsAsked ??= new Promise((res) => { fontsWait = res; toSandbox({ type: "font-list" }); })),   // asked once, shared
  outline: (font, content, size, wrap) => new Promise((res) => {
    const id = nextId++;
    waiting.set(id, (r) => res(r.error ? { error: r.error } : { paths: r.paths ?? [], dx: r.dx ?? 0, dy: r.dy ?? 0, w: r.w ?? 0, h: r.h ?? 0 }));
    toSandbox({ type: "outline", id, font, content, size, ...(wrap === undefined ? {} : { wrap }) });
  }),
};
setFontSource(figmaFonts);
