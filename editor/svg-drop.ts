import type { Plane, Profile, V2 } from "../src/model/geom";
import { groupSelection } from "./groups";
import { imageFiles } from "./image-store";
import { planePoint, syncProfile, type Doc, type ProfileShape } from "./model";
import { flatten, type PathRing, type ShapePath } from "./bezier";
import { applyMat, IDENTITY, nestRings, parsePathRings, parseTransform, pointsPath, shapePath, times, type Mat } from "./svg-import";

/**
 * SVG in, the file side (svg-import.ts reads the drawing): the filled outlines of a dropped .svg file, every
 * transform applied, as flat shapes on the drawing plane, centred where it was dropped, its longer side ICON_SIZE
 * units, upright as drawn (the file's y runs down, the plane's v up). Defs, clip paths, masks and <use> are left out.
 */
export const ICON_SIZE = 100;
const SKIP = new Set(["defs", "clipPath", "mask", "symbol", "pattern", "marker", "style", "script", "title", "desc", "metadata", "text", "image", "use", "foreignObject"]);

/** The filled outlines of an SVG document as Bézier shapes (curves kept), in its own units. */
export function outlinePathsOf(svg: Element): ShapePath[] {
  const out: ShapePath[] = [];
  const walk = (el: Element, m: Mat, fill: string) => {
    if (SKIP.has(el.localName)) return;
    const style = el.getAttribute("style") ?? "", own = /(?:^|;)\s*fill\s*:\s*([^;]+)/.exec(style)?.[1]?.trim() ?? el.getAttribute("fill");
    const f = own ?? fill, here = times(m, parseTransform(el.getAttribute("transform")));
    if (el.getAttribute("display") === "none" || /display\s*:\s*none/.test(style)) return;
    const num = (a: string) => parseFloat(el.getAttribute(a) ?? "0") || 0;
    const tag = el.localName;
    const d = tag === "path" ? el.getAttribute("d") : tag === "polygon" || tag === "polyline" ? pointsPath(el.getAttribute("points") ?? "") : shapePath(tag, num);
    if (d && f !== "none" && f !== "transparent") {
      const lin = (h: V2): V2 => [here[0] * h[0] + here[2] * h[1], here[1] * h[0] + here[3] * h[1]];   // handles: no translation
      const rings = parsePathRings(d).map((r) => ({ ...r, anchors: r.anchors.map((a) => ({ ...a, p: applyMat(here, a.p), ...(a.in ? { in: lin(a.in) } : {}), ...(a.out ? { out: lin(a.out) } : {}) })) }));
      out.push(...nestRings(rings));
    }
    for (const c of Array.from(el.children)) walk(c, here, f);
  };
  walk(svg, IDENTITY, "black");
  return out;
}

/** Bézier shapes laid on a plane like placeOutlines: centred on `at`, the longer side `size`, upright (y flipped). */
export function placePaths(paths: ShapePath[], plane: Plane, at: V2, nextId: () => number, size = ICON_SIZE): ProfileShape[] {
  const all = paths.flatMap((p) => flatten(p.outer));
  if (!all.length) return [];
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = size / Math.max(x1 - x0, y1 - y0, 1e-9), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return paths.map((p) => {
    const o: V2 = [at[0] + (p.outer.anchors[0].p[0] - cx) * k, at[1] - (p.outer.anchors[0].p[1] - cy) * k];
    const pt = ([x, y]: V2): V2 => [at[0] + (x - cx) * k - o[0], at[1] - (y - cy) * k - o[1]], vec = ([x, y]: V2): V2 => [x * k, -y * k];
    const ring = (r: PathRing): PathRing => ({ closed: r.closed, anchors: r.anchors.map((a) => ({ ...a, p: pt(a.p), ...(a.in ? { in: vec(a.in) } : {}), ...(a.out ? { out: vec(a.out) } : {}) })) });
    return syncProfile({ id: nextId(), kind: "profile", profile: { outer: [], holes: [] }, plane: { ...plane, o: planePoint(plane, o) }, thickness: 0, radius: 0,
      path: { outer: ring(p.outer), holes: p.holes.map(ring) } });
  });
}

/** Profiles laid on a plane as flat shapes: centred on `at` (plane coordinates), the longer side `size`. */
export function placeOutlines(profiles: Profile[], plane: Plane, at: V2, nextId: () => number, size = ICON_SIZE): ProfileShape[] {
  const all = profiles.flatMap((p) => p.outer);
  if (!all.length) return [];
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = size / Math.max(x1 - x0, y1 - y0, 1e-9), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const toPlane = ([x, y]: V2): V2 => [at[0] + (x - cx) * k, at[1] - (y - cy) * k];           // the file's y runs down
  return profiles.map((p) => {
    const outer = p.outer.map(toPlane), holes = p.holes.map((h) => h.map(toPlane)), o = outer[0];
    // each shape's plane origin sits on its first corner, as for drawn shapes (it snaps and moves by it)
    const local = (q: V2): V2 => [q[0] - o[0], q[1] - o[1]];
    return { id: nextId(), kind: "profile", profile: { outer: outer.map(local), holes: holes.map((h) => h.map(local)) }, plane: { ...plane, o: planePoint(plane, o) }, thickness: 0, radius: 0 };
  });
}

/** The SVG files among dropped files. */
export const svgFiles = (list: FileList | null | undefined) => Array.from(list ?? []).filter((f) => f.type === "image/svg+xml" || /\.svg$/i.test(f.name));

/** The document with a dropped file's shapes added on top: one shape named after the file, or several grouped under its name. */
export function withIcon(doc: Doc, make: (nextId: () => number) => ProfileShape[], name: string): { doc: Doc; ids: number[] } {
  let next = doc.nextId;
  const made = make(() => next++), ids = made.map((s) => s.id);
  const added: Doc = { ...doc, shapes: [...doc.shapes, ...made], nextId: next };
  if (made.length === 1) return { doc: { ...added, shapes: added.shapes.map((s) => (s.id === ids[0] ? { ...s, name } : s)) }, ids };
  const grouped = groupSelection(added, new Set(ids));
  return { doc: { ...grouped, groups: (grouped.groups ?? []).map((g) => (g.id === next ? { ...g, name } : g)) }, ids };
}

export type DropHost = {
  /** Where on the drawing plane a screen point is, and the plane (null: the plane is seen edge-on). */
  planeAt: (p: V2) => { plane: Plane; at: V2 } | null;
  /** Adds the shapes a file made, as one undo step, named after the file (several: grouped). */
  add: (shapes: (nextId: () => number) => ProfileShape[], name: string) => void;
  say: (m: string) => void;
  /** Adds dropped pictures, side by side from here. */
  addImages: (files: File[], p: V2) => void;
  /** A dropped .json editor document (doc-open.ts). */
  openDoc?: (file: File) => void;
};
/** Dropping .svg files on the canvas: each becomes flat shapes where it was dropped (several files: side by side). */
export function svgDrop(target: HTMLElement | SVGSVGElement, host: DropHost) {
  const local = (e: DragEvent): V2 => { const r = target.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  // a file let go beside the canvas must not open in place of the editor
  for (const t of ["dragover", "drop"] as const) window.addEventListener(t, (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
  target.addEventListener("dragover", (e) => {
    const ev = e as DragEvent;
    if (!ev.dataTransfer?.types.includes("Files")) return;
    ev.preventDefault(); ev.dataTransfer.dropEffect = "copy";
  });
  target.addEventListener("drop", async (e) => {
    const ev = e as DragEvent, files = svgFiles(ev.dataTransfer?.files);
    if (!ev.dataTransfer?.types.includes("Files")) return;
    ev.preventDefault();
    const json = Array.from(ev.dataTransfer?.files ?? []).find((f) => /\.json$/i.test(f.name));
    if (json && host.openDoc) { host.openDoc(json); return; }
    // an export carries its document (filled-svg.ts): it opens for editing instead of becoming flat shapes
    for (const f of files) if (host.openDoc && (await f.text()).includes('<metadata id="fillux-doc">')) { host.openDoc(f); return; }
    const pictures = imageFiles(ev.dataTransfer?.files);
    if (pictures.length) host.addImages(pictures, local(ev));
    if (!files.length) { if (!pictures.length) host.say("Drop pictures (PNG, JPEG, GIF, WebP) or .svg files here."); return; }
    const spot = host.planeAt(local(ev));
    if (!spot) { host.say("This view sees the drawing plane edge-on: turn the view, then drop again."); return; }
    for (const [i, file] of files.entries()) {
      const name = file.name.replace(/\.svg$/i, "");
      try {
        const doc = new DOMParser().parseFromString(await file.text(), "image/svg+xml"), root = doc.documentElement;
        if (root.localName !== "svg" || doc.getElementsByTagName("parsererror").length) { host.say(`${file.name}: not a readable SVG.`); continue; }
        // curves kept (parsePathRings): the dropped icon is editable with the Pen, Direct Selection and Pathfinder
        const paths = outlinePathsOf(root);
        if (!paths.length) { host.say(`${file.name}: no filled shapes (outlines only stroked are left out).`); continue; }
        const at: V2 = [spot.at[0] + i * ICON_SIZE * 1.2, spot.at[1]];
        host.add((nextId) => placePaths(paths, spot.plane, at, nextId), name);
        host.say(`${file.name}: ${paths.length} flat shape${paths.length > 1 ? "s" : ""} with editable curves${paths.length > 1 ? ", grouped" : ""}.`);
      } catch (err) {
        host.say(`${file.name}: could not be read (${err instanceof Error ? err.message : "unknown error"}).`);
      }
    }
  });
}
