import { Cam, proj, towardViewer } from "../src/core/iso";
import { depthOrder, screenOverlap } from "../src/model/depth-order";
import { DEFAULT_LOOK, drawFilled, filledMarkup, type ClipNode, type FillDrawing, type Look } from "../src/model/fill";
import { planePoint, PX_PER_UNIT, VIEWS, type Doc } from "./model";
import type { V2 } from "../src/model/geom";
import { ringToSvg } from "./bezier";
import { tones } from "../src/scene/fill-paint";
import { clipTree, lidOf } from "./clips";
import { imageUrl, placeOf } from "./image-store";
import { partsOf } from "./exports";
import { decalAway, placeDecals } from "./decals";

/**
 * The object ready to place: filled faces (no outlines), one group per shape, faces named by tone, so it can be
 * recoloured or taken apart in Figma. The viewBox hugs the drawing (gen/render.mjs places a part by its viewBox), and the
 * editable document rides along in <metadata>, so the file opens again in the editor.
 */
const SCALE = PX_PER_UNIT;   // world units → px (4): a 100-unit object is about 400 px wide
const PAD = 4;
const NUMS = /-?\d+(?:\.\d+)?/g;

export const lookOf = (doc: Doc): Look => ({ ...DEFAULT_LOOK, ...(doc.look ?? {}) });

/** The direction a camera looks from: turned `az` degrees about the vertical, `k` how far it looks down (view-gizmo.ts). */
export type ExportFacing = { az: number; k: number };

/**
 * The camera an object is exported through: straight from the front for the front look with a sweep; otherwise
 * the way the editor looks at it when it is exported (`facing`: Front in 2D mode, Iso 30°, or turned by hand), so what is placed is what was seen; Iso 30° when no facing is given .
 */
export function exportCamera(look: Look, facing?: ExportFacing) {
  const C = look.depth === "front25" ? Cam(0, 0, SCALE)
    : facing ? Cam(facing.az, facing.k, SCALE) : Cam(VIEWS.iso.az, VIEWS.iso.k, SCALE);
  return { C, P: proj(C) };
}

type Extent = [number, number, number, number];
const around = (bs: Extent[]): Extent | null => (bs.length ? [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))] : null);
/** The box of what is seen: of a clip group, only what its mask lets through. */
function extent(dr: FillDrawing, tree: readonly ClipNode[]): Extent | null {
  const ofPath = (d: string): Extent[] => {
    const n = (d.match(NUMS) ?? []).map(Number), xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
    return xs.length && ys.length ? [[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]] : [];
  };
  const ofPart = (i: number) => dr.parts.filter((p) => p.index === i).flatMap((p) => [...(p.sweep ? [p.sweep.d] : []), ...p.faces.map((f) => f.d)]).flatMap(ofPath);
  const ofNode = (n: ClipNode): Extent[] => {
    if ("part" in n) return ofPart(n.part);
    if (n.lid !== undefined) return n.masks.flatMap(ofPart);                   // a solid mask: its artwork never reaches past it
    const a = around(n.kids.flatMap(ofNode)), b = around(n.masks.flatMap(ofPart));
    if (!a || !b) return a ? [a] : [];
    const c: Extent = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
    return c[0] < c[2] && c[1] < c[3] ? [c] : [];
  };
  return around([...(dr.shadow ? ofPath(dr.shadow.d) : []), ...tree.flatMap(ofNode)]);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** `straight`: tones as seen straight on (Look.front), for a drawing shown flat. */
export function filledSvg(doc: Doc, title: string, facing?: ExportFacing, straight = false): string {
  const look = { ...lookOf(doc), front: straight }, { C, P } = exportCamera(look, facing), view = towardViewer(C);
  // lines (the Line tool) have no fill to draw; a drawing on a face turned away is not seen (decals.ts)
  const all = partsOf(doc), hosts = new Set(all.flatMap((p) => (p.id === undefined ? [] : [p.id])));
  const parts = all.filter((p) => p.mesh.faces.length && !decalAway({ id: p.id ?? -1, on: p.on, facing: p.facing }, view, hosts));
  const meshes = parts.map((p) => p.mesh);
  const order = placeDecals(depthOrder(meshes, view, (a, b) => parts[a].layer - parts[b].layer || a - b, screenOverlap(meshes, P)), parts.map((p, i) => ({ id: p.id ?? -1 - i, on: p.on, copy: p.copies && p.copies > 1 ? (p.copy ?? 0) % p.copies : undefined })));
  const drawing = drawFilled(P, C, meshes, order, parts.map((p) => p.fill ?? ""), look, parts.map((p) => p.faceFills), parts.map((p) => p.gradient), parts.map((p) => p.patterns));
  // flat shapes drawn with curves go out as their Bézier paths (Figma gets editable curves), one face in their token
  const curved = { ...drawing, parts: drawing.parts.map((dp) => {
    const c = parts[dp.index].curve;
    if (!c) return dp;
    const map = (uv: V2) => P(...planePoint(c.plane, uv)) as V2;
    // an open path goes out as a real stroke: its line, no fill, the stroke's width in px
    if (c.strokeWidth) return { ...dp, faces: [{ d: ringToSvg(c.path.outer, map), tone: "top" as const, fill: c.strokeColor ?? tones(parts[dp.index].fill ?? "").top, line: c.strokeWidth * SCALE }] };
    const d = [c.path.outer, ...c.path.holes].map((r) => ringToSvg(r, map)).join("");
    const gr = parts[dp.index].gradient;
    const box = dp.faces[0]?.gradientBox, marks = dp.faces[0]?.pattern, spray = dp.faces[0]?.spray;
    return { ...dp, faces: [{ d, tone: "top" as const, fill: gr ? gr.stops[0].color : tones(parts[dp.index].fill ?? "").top, ...(gr ? { gradient: gr, ...(box ? { gradientBox: box } : {}), ...(spray ? { spray } : {}) } : {}), ...(marks ? { pattern: marks } : {}) }] };
  }).map((dp) => {
    const pic = parts[dp.index].image;                                         // a picture fills its rectangle
    if (!pic || !dp.faces.length) return dp;
    const { d, m } = placeOf(pic.shape, pic.info, P);
    return { ...dp, faces: [{ ...dp.faces[0], d, image: { id: pic.info.id, href: imageUrl(pic.info.id), m } }] };
  }).map((dp) => {
    // a closed flat shape's stroke (the Fill box's Stroke swatch) rides on its fill
    const o = parts[dp.index].outline;
    return o ? { ...dp, faces: dp.faces.map((f) => ({ ...f, outline: { color: o.color, width: o.width * SCALE } })) } : dp;
  }) };
  const tree = clipTree(doc, curved.parts.map((p) => p.index), (i) => doc.shapes.find((s) => s.id === parts[i].id), (g) => lidOf(doc, g, P, view));
  const inner = filledMarkup(curved, parts.map((p) => p.name), parts.map((p) => p.id), tree);   // data-shape: which shape a layer is (the Figma plugin)
  const b = extent(curved, tree) ?? [0, 0, 1, 1];
  // room for half of the widest stroke, which reaches past its path
  const pad = PAD + Math.max(0, ...curved.parts.flatMap((p) => p.faces.map((f) => (f.line ?? f.outline?.width ?? 0) / 2)));
  const vb = [b[0] - pad, b[1] - pad, b[2] - b[0] + 2 * pad, b[3] - b[1] + 2 * pad].map((v) => Math.round(v * 100) / 100);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(" ")}" width="${vb[2]}" height="${vb[3]}" fill="none" role="img" aria-label="${esc(title)}">`,
    `<metadata id="fillux-doc">${esc(JSON.stringify(doc))}</metadata>`,
    inner,
    `</svg>`,
  ].join("\n");
}

/** The editable document kept inside an exported SVG, or null. */
export function docFromSvg(svg: string): Doc | null {
  const m = svg.match(/<metadata id="fillux-doc">([\s\S]*?)<\/metadata>/);
  if (!m) return null;
  const text = m[1].replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
  try { return JSON.parse(text) as Doc; } catch { return null; }
}
