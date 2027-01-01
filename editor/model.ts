import { Cam, proj, type Camera, type Projector } from "../src/core/iso";
import { add, cross, dot, extrudeProfile, norm, scale, wiresBy, type Face, type Mesh, type Plane, type Profile, type V2, type V3 } from "../src/model/geom";
import { stagesOf, withStages, type Repeat } from "./repeat";
import type { Anim, Motion } from "../src/scene/choreo";
import type { StageView } from "../src/scene/mesh-scene";
import type { Paint } from "../src/scene/paint";
import type { Look } from "../src/model/fill";
import type { Gradient } from "../src/scene/gradient";
import type { Pattern } from "../src/scene/pattern";
import type { TextInfo } from "./text";
import { cutMesh, type Cut } from "./cuts";
import type { ImageInfo } from "./image-store";
import { taperMesh, type FlatSide } from "./taper-mesh";
import { ballMesh } from "./ball";
import { flatten, type ShapePath } from "./bezier";
import { strokeOutline } from "./path-ops";
import { roundedMesh, type RoundAxis } from "./mesh-round";

/** A shape in the builder: a flat profile on a plane, pushed `thickness` along the plane's normal (0 = flat). */
/**
 * Layer fields (Layers panel): `name` shown in the list, `hidden` not drawn or exported, `locked` not picked on the
 * canvas. `repeats`: the shape is drawn several times, evenly spaced, one repeat after another (repeat.ts); `repeat`
 * is the single one older documents kept. `anims`: its motions (src/scene/choreo.ts), played by every copy; `seq`: its place
 * among shapes animated together (anim-order.ts), so separate shapes stagger like copies. `group`: the innermost group
 * it sits in (groups.ts). `paint`: its line's own colour or gradient (paint.ts). `fill`: its colour (fill-paint.ts).
 */
/** A side's own colour or gradient: the piece with a facet whose outward normal is `n` (world) takes it instead of a tone. */
/** `part`: on a solid cut with the Scissors, the part it was given to (cuts.ts). */
export type FaceFill = { n: V3; part?: string; fill: string; gradient?: Gradient; pattern?: Pattern };
/** `on`: the object this shape is drawn on (isolation mode, decals.ts); `out`: its plane's n points out of that object (a
 * shape pasted there), not into it as for one drawn there. */
export type LayerInfo = { on?: number; out?: boolean; name?: string; hidden?: boolean; locked?: boolean; repeats?: Repeat[]; repeat?: Repeat; anims?: Anim[]; seq?: number; group?: number; paint?: Paint; fill?: string; faceFills?: FaceFill[]; gradient?: Gradient; pattern?: Pattern };
/** `radii`: one radius per outline corner (Direct Selection), used instead of `radius` when present. `ball`: the
 * ellipse made into a round solid (ball.ts), its thickness its height. */
/** `path`: its editable Bézier outline (2D mode, bezier.ts); when present, `profile` is regenerated from it (syncProfile).
 * `stroke`: an open path drawn as a round-capped stroke of one colour; its profile is the stroke's outline. */
/** A drawn solid's two ends. `taper`: each end's size, 0 (a point) to 1 (as drawn), shrunk about its centre (taper.ts). */
export type Lid = "top" | "bottom";
/** `image`: a picture filling its rectangle (image-store.ts); it stays flat. */
/** `text` + `glyphs`: a text (Type tool, text.ts): its words, font and size, and its glyph shapes in the plane (the first
 * one is also `profile`); extruded together, never rounded. */
export type ProfileShape = { id: number; kind: "profile"; profile: Profile; plane: Plane; thickness: number; radius: number; radii?: number[]; ball?: boolean; ghost?: boolean; path?: ShapePath; stroke?: StrokeStyle; text?: TextInfo; glyphs?: Profile[]; taper?: Partial<Record<Lid, number>>; cuts?: Cut[]; image?: ImageInfo } & LayerInfo;
export type StrokeStyle = { width: number; fill: string };
/** Export pixels per world unit (filled-svg.ts): a stroke `width` of 1 unit is 4 px in Figma. */
export const PX_PER_UNIT = 4;
/** A new open Pen path: a thin real stroke, 1 px in Figma, no longer a thick filled band. */
export const DEFAULT_STROKE = 1 / PX_PER_UNIT;
/** Editor figures' lines: one weight for all, grey #8E8E97. */
export const LINE_WEIGHT = 0.5, LINE_INK = "#8e8e97";
/** The canvas grid: steps of GRID, BOARD_STEPS of them each way from the origin (the preview is framed to it). */
export const GRID = 10, BOARD_STEPS = 30;
/** The radius of corner i: its own if it has one, else the shape's. */
export const radiusAt = (s: ProfileShape, i: number): number => s.radii?.[i] ?? s.radius;
/** The line around a shape: a flat shape's stroke, a solid's outline around each side seen. An open path and a Line are lines themselves. */
export const outlineOf = (s: Shape): StrokeStyle | null => (s.stroke && !(s.kind === "profile" && s.path && !s.path.outer.closed) && !isLine(s) ? s.stroke : null);
/** A solid made by a 3D merge or cut: kept as its faces. A line (the Line tool) is one with no faces, only wires. */
/** `taperFrom`: the solid before one of its sides was tapered (taper.ts), in the mesh's own coordinates, so it can be opened again. */
/** `cornerRadii`: a stepped solid's corners rounded, by corner seen along `roundAxis` (default z: the upright corners; mesh-round.ts). */
/** `axes`: its own directions once it has been turned (none: the world's), which hold its pattern (pattern-frames.ts). */
export type MeshShape = { id: number; kind: "mesh"; mesh: Mesh; offset: V3; axes?: [V3, V3, V3]; ghost?: boolean; cornerRadii?: Record<string, number>; roundAxis?: RoundAxis; taperFrom?: { mesh: Mesh; side: FlatSide; s: number }; stroke?: StrokeStyle } & LayerInfo;
export type Shape = ProfileShape | MeshShape;
/** A group of shapes (Cmd+G, groups.ts): its own id (from the same count as shapes), name, the group it sits in, and its
 * motions, played by the whole group as one block. */
/** `clip`: a clip group's mask, one of the shapes in it (clips.ts). */
export type Group = { id: number; name?: string; parent?: number; clip?: number; anims?: Anim[]; seq?: number };
/** `motion`: how the figure plays its shapes' motions (none: the default, a loop with hover). `groups`: see Group. */
/** `frame`: the camera frame set by hand (camera-view.ts); none: framed to the figure. */
/** `look`: how the object is filled — depth mode, sweep, offset shadow (src/model/fill.ts); none: DEFAULT_LOOK. */
export type Doc = { shapes: Shape[]; nextId: number; motion?: Motion; groups?: Group[]; frame?: StageView; look?: Look };

export type ViewName = "iso" | "front" | "side" | "top";
export const VIEWS: Record<ViewName, { label: string; az: number; k: number; key: string }> = {
  iso: { label: "Iso 30°", az: 45, k: Math.tan((30 * Math.PI) / 180), key: "2" },   // 30° arms
  front: { label: "Front", az: 0, k: 0, key: "3" },
  side: { label: "Side", az: 90, k: 0, key: "4" },
  top: { label: "Top", az: 0, k: 1, key: "" },                                // no button or key: 2D is this view
};

/** The plane new shapes are drawn on in each view: the floor for iso and top, a wall facing the viewer otherwise. */
export function drawingPlane(view: ViewName, at = 0): Plane {
  if (view === "front") return { o: [0, at, 0], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] };
  if (view === "side") return { o: [at, 0, 0], u: [0, 1, 0], v: [0, 0, 1], n: [1, 0, 0] };
  return { o: [0, 0, at], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
}

export function camera(view: ViewName, zoom: number, pan: V2): { C: Camera; P: Projector } {
  return cameraAt(VIEWS[view].az, VIEWS[view].k, zoom, pan);
}
/** A camera turned `az` degrees about the vertical, `k` the sine of how far it looks down (0 level, 1 from above). */
export function cameraAt(az: number, k: number, zoom: number, pan: V2): { C: Camera; P: Projector } {
  const C = Cam(az, k, zoom);
  C.ox = pan[0]; C.oy = pan[1];
  return { C, P: proj(C) };
}

/** The mesh of a shape, flat shapes included (one face, drawn by its outline). */
export function meshOf(s: Shape): Mesh {
  const m = baseMeshOf(s);
  return withStages(m, stagesOf(s));
}
/** A drawn solid whose faces the Scissors can cut. */
export const cuttable = (s: Shape): s is ProfileShape => s.kind === "profile" && s.thickness > 0.01 && !s.ball && !s.glyphs;
export const cutSource = (s: ProfileShape) => ({ profile: s.profile, plane: s.plane, thickness: s.thickness, radii: s.radii ?? s.radius, taper: s.taper, cuts: s.cuts });
/** The shape's own mesh, without its repeats. */
export function baseMeshOf(s: Shape): Mesh {
  if (cuttable(s) && s.cuts?.length) return cutMesh(cutSource(s), baseMeshOf({ ...s, cuts: undefined }));
  if (s.kind === "profile" && s.taper && s.thickness > 0.01 && !s.ball) {
    const plain = baseMeshOf({ ...s, taper: undefined });
    return (["top", "bottom"] as const).reduce((m, l) => taperMesh(m, lidSide(s, l), s.taper![l] ?? 1), plain);
  }
  if (s.kind === "profile" && s.ball) return ballMesh(s);
  if (s.kind === "mesh") {
    const m = s.cornerRadii ? roundedMesh(s.mesh, s.cornerRadii, s.roundAxis) : s.mesh;
    return { faces: m.faces.map((f) => moveFace(f, s.offset)), corners: m.corners.map(([a, b]) => [add(a, s.offset), add(b, s.offset)]), ...wiresBy(m, (p) => add(p, s.offset)) };
  }
  if (s.glyphs) return glyphMesh(s.glyphs, s.plane, s.thickness);
  if (s.thickness > 0.01) return extrudeProfile(s.profile, s.plane, s.thickness, s.radii ?? s.radius);
  // a flat shape: both sides, so it shows from either side of its plane
  const m = extrudeProfile(s.profile, s.plane, 0, s.radii ?? s.radius);
  return { faces: m.faces.slice(0, 2), corners: [] };
}
/** The plane of a drawn solid's end, as a side of its mesh. */
export function lidSide(s: ProfileShape, l: Lid): FlatSide {
  const n = norm(s.plane.n), d = dot(n, s.plane.o);
  return l === "top" ? { n, d: d + s.thickness * Math.hypot(...s.plane.n) } : { n: scale(n, -1), d: -d };
}
/** A text's glyphs as one mesh: each glyph extruded (or, flat, its two sides). */
function glyphMesh(glyphs: readonly Profile[], plane: Plane, thickness: number): Mesh {
  const parts = glyphs.map((g) => extrudeProfile(g, plane, Math.max(0, thickness), 0)).map((m) => (thickness > 0.01 ? m : { faces: m.faces.slice(0, 2), corners: [] }));
  return { faces: parts.flatMap((m) => m.faces), corners: parts.flatMap((m) => m.corners) };
}
const moveFace = (f: Face, d: V3): Face => ({ ...f, outer: f.outer.map((p) => add(p, d)), holes: f.holes.map((h) => h.map((p) => add(p, d))), n: f.n });

/**
 * The point of a plane under a screen point. The camera is a linear map, so the plane's (a, b) come from a 2 x 2 solve:
 * screen = P(o) + a P'(u) + b P'(v).
 */
export function screenToPlane(P: Projector, pl: Plane, sx: number, sy: number): V2 | null {
  const o = P(...pl.o), pu = sub3(P(...add(pl.o, pl.u)), o), pv = sub3(P(...add(pl.o, pl.v)), o);
  const det = pu[0] * pv[1] - pu[1] * pv[0];
  if (Math.abs(det) < 1e-9) return null;                          // the plane is edge-on in this view
  const dx = sx - o[0], dy = sy - o[1];
  return [(dx * pv[1] - dy * pv[0]) / det, (pu[0] * dy - pu[1] * dx) / det];
}
const sub3 = (a: [number, number], b: [number, number]): [number, number] => [a[0] - b[0], a[1] - b[1]];

export const planePoint = (pl: Plane, [a, b]: V2): V3 => add(add(pl.o, pl.u, a), pl.v, b);
export const translate = (s: Shape, d: V3): Shape =>
  s.kind === "mesh" ? { ...s, offset: add(s.offset, d) } : { ...s, plane: { ...s.plane, o: add(s.plane.o, d) } };
export const unit = (v: V3) => norm(v);
/** A line drawn with the Line tool: a mesh shape with free lines and no faces. */
/** A solid with its corner rounding made part of its faces (before it is turned or copied, which the rounding keys do not follow). */
export const baked = (s: MeshShape): MeshShape => { if (!s.cornerRadii) return s; const { cornerRadii, roundAxis, ...rest } = s; return { ...rest, mesh: roundedMesh(s.mesh, cornerRadii, roundAxis) }; };
export const isLine = (s: Shape): boolean => s.kind === "mesh" && !s.mesh.faces.length && !!s.mesh.wires?.length;
export { cross, scale };

/**
 * A shape's polyline from its Bézier path: a closed path flattens; an open path with a stroke becomes the stroke's
 * outline (so it renders, exports and extrudes as the filled shape it is). Rounding belongs to the path, so radii go.
 * Shapes without a path come back unchanged.
 */
export function syncProfile(s: ProfileShape): ProfileShape {
  if (!s.path) return s;
  if (!s.path.outer.closed) {
    const outline = strokeOutline(s.path.outer, s.stroke?.width ?? 6)[0];
    if (!outline) return s;
    return { ...s, radius: 0, radii: undefined, profile: { outer: flatten(outline.outer), holes: outline.holes.map((h) => flatten(h)) } };
  }
  return { ...s, radius: 0, radii: undefined, profile: { outer: flatten(s.path.outer), holes: s.path.holes.map((h) => flatten(h)) } };
}
