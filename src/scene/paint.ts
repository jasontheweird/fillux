/**
 * A part's line paint: instead of the figure's one grey line, a colour of its own or a gradient
 * along it (two colours, at an angle, across the part's own box). Shared by the editor's canvas, the web figure and
 * the SVG / Figma export. Colours are #rrggbb only (what a colour picker gives), so nothing else reaches the markup.
 */
export type Paint = { kind: "color"; color: string } | { kind: "gradient"; from: string; to: string; angle: number };

const HEX = /^#[0-9a-f]{6}$/i;
const hex = (c: string, fallback = "#8e8e97") => (HEX.test(c) ? c.toLowerCase() : fallback);
/** A paint with only safe values in it (or none). */
export function cleanPaint(p: unknown): Paint | undefined {
  if (!p || typeof p !== "object") return undefined;
  const q = p as Record<string, unknown>;
  if (q.kind === "color" && typeof q.color === "string") return { kind: "color", color: hex(q.color) };
  if (q.kind === "gradient" && typeof q.from === "string" && typeof q.to === "string") {
    const a = Number(q.angle);
    return { kind: "gradient", from: hex(q.from), to: hex(q.to), angle: Number.isFinite(a) ? ((a % 360) + 360) % 360 : 0 };
  }
  return undefined;
}
/** The stroke value for a paint: its colour, or the gradient `id` defines. */
export const paintStroke = (p: Paint, id: string) => (p.kind === "color" ? hex(p.color) : `url(#${id})`);
/** The gradient's definition (SVG markup), across the line's own box, turned by its angle about the box's middle. */
export const gradientDef = (p: Paint, id: string) =>
  p.kind !== "gradient" ? "" : `<linearGradient id="${id}" gradientUnits="objectBoundingBox" gradientTransform="rotate(${p.angle} 0.5 0.5)"><stop offset="0" stop-color="${hex(p.from)}"/><stop offset="1" stop-color="${hex(p.to)}"/></linearGradient>`;
/** The same as an element (for pages that build their SVG node by node). */
export function gradientNode(doc: Document, p: Paint, id: string): Element | null {
  if (p.kind !== "gradient") return null;
  const NS = "http://www.w3.org/2000/svg", g = doc.createElementNS(NS, "linearGradient");
  g.setAttribute("id", id); g.setAttribute("gradientUnits", "objectBoundingBox"); g.setAttribute("gradientTransform", `rotate(${p.angle} 0.5 0.5)`);
  for (const [off, c] of [[0, p.from], [1, p.to]] as const) { const s = doc.createElementNS(NS, "stop"); s.setAttribute("offset", String(off)); s.setAttribute("stop-color", hex(c)); g.append(s); }
  return g;
}
