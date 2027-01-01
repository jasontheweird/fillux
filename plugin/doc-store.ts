/**
 * The editable document kept on a placed Figma layer (pluginData). One pluginData entry may hold at most 100 kB
 * (Figma Plugin API, setPluginData), so the JSON is split into chunks of CHUNK_CHARS characters: at most 3 UTF-8 bytes
 * a character keeps each entry under 100 kB. Keys: `doc.n` (how many chunks), `doc.0`, `doc.1`, …
 */
export const CHUNK_CHARS = 30_000;
const COUNT_KEY = "doc.n";
const chunkKey = (i: number) => `doc.${i}`;

/** Something that holds pluginData: a Figma node, or a fake one in tests. */
export type PluginDataHolder = {
  getPluginData(key: string): string;
  setPluginData(key: string, value: string): void;
};

/** The JSON text cut into pieces of at most `size` characters (one empty piece for empty text). */
export function splitText(text: string, size = CHUNK_CHARS): string[] {
  if (size <= 0) throw new Error("chunk size must be positive");
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  return parts.length ? parts : [""];
}

/** Stores the document on the node, removing chunks an older, longer document left behind. */
export function writeDoc(node: PluginDataHolder, json: string): void {
  const before = Number(node.getPluginData(COUNT_KEY)) || 0;
  const parts = splitText(json);
  parts.forEach((p, i) => node.setPluginData(chunkKey(i), p));
  for (let i = parts.length; i < before; i++) node.setPluginData(chunkKey(i), "");   // "" deletes the key
  node.setPluginData(COUNT_KEY, String(parts.length));
}

/** The document stored on the node, or null when it has none (or a chunk is missing). */
export function readDoc(node: PluginDataHolder): string | null {
  const n = Number(node.getPluginData(COUNT_KEY));
  if (!Number.isInteger(n) || n <= 0) return null;
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(node.getPluginData(chunkKey(i)));
  const text = parts.join("");
  return text.length ? text : null;
}

/** The editable document carried in an export's <metadata id="fillux-doc"> (filled-svg.ts), as JSON text. */
export function docFromExport(svg: string): string | null {
  const m = svg.match(/<metadata id="fillux-doc">([\s\S]*?)<\/metadata>/);
  if (!m) return null;
  return m[1].replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
}

/** The export without its metadata: Figma only needs the drawing. */
export const withoutMetadata = (svg: string): string => svg.replace(/<metadata id="fillux-doc">[\s\S]*?<\/metadata>\s*/, "");
