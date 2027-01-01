import { readDoc, writeDoc, type PluginDataHolder } from "./doc-store";

/**
 * Every object of a placed drawing can be edited, inside its frame or not. The frame keeps the whole
 * document; each object in it also keeps a document of its own (that one shape), tied to the frame by a key:
 *  - any layer picked inside the frame opens the whole drawing;
 *  - an object taken out of it (ungrouped, dragged or copied elsewhere) opens alone.
 */
const DRAWING_KEY = "drawing", PART_KEY = "partOf";

/** A layer as far as finding its drawing goes (a Figma node, or a fake one in tests). */
export type Layer = PluginDataHolder & { type: string; name: string; parent: unknown };
const parentOf = (n: Layer): Layer | null => {
  const p = n.parent as Layer | null;
  return p && typeof p.getPluginData === "function" && p.type !== "PAGE" && p.type !== "DOCUMENT" ? p : null;
};

/** The layer holding the document to edit when `node` is picked; null when there is none, or it is inside an instance (Figma lets nothing be replaced there). */
export function drawingOf<T extends Layer>(node: T): T | null {
  const up: Layer[] = [];
  for (let n: Layer | null = node; n; n = parentOf(n)) up.push(n);
  const i = up.findIndex((n) => readDoc(n) !== null);
  if (i < 0 || up.slice(i + 1).some((n) => n.type === "INSTANCE")) return null;
  const key = up[i].getPluginData(PART_KEY);
  const whole = key ? up.slice(i + 1).find((n) => n.getPluginData(DRAWING_KEY) === key && readDoc(n) !== null) : undefined;
  return (whole ?? up[i]) as T;
}

type ShapeJson = { id: number } & Record<string, unknown>;
/** The document of one shape alone: out of its group, off the shape it was drawn on, a repeated one as a single copy. */
export function docOfShape(json: string, id: number): string | null {
  const doc = JSON.parse(json) as { shapes?: ShapeJson[] } & Record<string, unknown>;
  const shape = doc.shapes?.find((s) => s.id === id);
  if (!shape) return null;
  const { group: _g, on: _o, repeat: _r, repeats: _rs, ...alone } = shape;
  const { groups: _gs, ...rest } = doc;
  return JSON.stringify({ ...rest, shapes: [alone] });
}

/** The document of one group alone (a clip group): its shapes and the groups inside it. */
export function docOfGroup(json: string, id: number): string | null {
  type G = { id: number; parent?: number } & Record<string, unknown>;
  const doc = JSON.parse(json) as { shapes?: ShapeJson[]; groups?: G[] } & Record<string, unknown>, all = doc.groups ?? [];
  const within = (g: unknown): boolean => { for (let at = all.find((q) => q.id === g), n = 0; at && n < all.length; at = all.find((q) => q.id === at!.parent), n++) if (at.id === id) return true; return false; };
  const shapes = (doc.shapes ?? []).filter((s) => within(s.group)).map(({ on: _o, ...s }) => s), groups = all.filter((g) => within(g.id)).map((g) => { if (g.id !== id) return g; const { parent: _p, ...top } = g; return top; });
  return shapes.length ? JSON.stringify({ ...doc, shapes, groups }) : null;
}

/** The top layers of an export in drawing order: layer name, and the shape or the clip group it is (filled-svg.ts writes data-shape and data-group). */
export function partsOfExport(svg: string): Array<{ name: string; id: number; group?: true }> {
  const out: Array<{ name: string; id: number; group?: true }> = [];
  let depth = 0;
  for (const [tag, attrs] of svg.matchAll(/<g\b([^>]*)>|<\/g>/g)) {
    if (tag === "</g>") { depth--; continue; }
    const m = depth++ === 0 && /id="([^"]*)" data-(shape|group)="(\d+)"/.exec(attrs);
    if (m) out.push({ name: m[1], id: Number(m[3]), ...(m[2] === "group" ? { group: true as const } : {}) });
  }
  return out;
}

/** Stores the whole document on `holder` and each object's own one on its layer; `layers` are the drawing's top layers. */
export function storeDrawing(holder: Layer, layers: readonly Layer[], svg: string, json: string, key: string, relaunch: (n: Layer) => void): void {
  writeDoc(holder, json);
  holder.setPluginData(DRAWING_KEY, key);
  const parts = partsOfExport(svg), objects = layers.filter((l) => l !== holder && l.name !== "shadow");
  if (parts.length !== objects.length) return;                       // Figma built the layers another way: the frame alone opens
  objects.forEach((layer, i) => {
    const { name, id, group } = parts[i], mine = layer.name === name || layer.name.startsWith(name + " "), own = !mine ? null : group ? docOfGroup(json, id) : docOfShape(json, id);
    if (!own) return;
    writeDoc(layer, own);
    layer.setPluginData(PART_KEY, key);
    relaunch(layer);
  });
}
