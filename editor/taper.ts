import { inPolygon, add, dot, scale, wiresBy, type Mesh, type Plane, type V2, type V3 } from "../src/model/geom";
import type { Projector } from "../src/core/iso";
import { smoothSurfaces } from "../src/model/fill";
import { baseMeshOf, lidSide, type Lid, type MeshShape, type ProfileShape, type Shape } from "./model";
import { onSide, sideCentre, taperMesh, unit, type FlatSide } from "./taper-mesh";

export { taperMesh } from "./taper-mesh";

/**
 * Taper (E; ): drag on a flat face of a solid; the face shrinks toward its own centre while the rest of
 * the solid stays put. Its largest size is the untapered face, its smallest one point: a cylinder's lid gives a cone, a
 * box's lid a pyramid, partway a frustum. It can always be opened again: the lid of a drawn solid keeps its taper as a
 * value on the shape (the outline and thickness stay as they were); any other face becomes a mesh that remembers the
 * solid before the taper (`taperFrom`). Once the face is a point, press anywhere on the solid to pull it open.
 */
/** The flat side under a screen point (the nearest facet turned to the viewer), "curved" on a round side, or null. */
export function flatSideAt(m: Mesh, P: Projector, toward: V3, p: V2): FlatSide | "curved" | null {
  let best = -1, bestDepth = -Infinity;
  m.faces.forEach((f, i) => {
    if (dot(f.n, toward) <= 1e-6 || f.outer.length < 3) return;
    const depth = f.outer.reduce((t, q) => t + dot(q, toward), 0) / f.outer.length;
    if (depth > bestDepth && inPolygon(f.outer.map((q) => P(...q) as V2), p)) { best = i; bestDepth = depth; }
  });
  if (best < 0) return null;
  const f = m.faces[best], n = unit(f.n), surf = smoothSurfaces(m, toward)[best];
  if (surf.fills.some((q) => dot(unit(q), n) < 1 - 1e-3)) return "curved";   // facets of one round surface
  return { n, d: dot(n, f.outer[0]) };
}

/** The shape as a mesh shape holding `mesh` (world coordinates), keeping its name, colours, layers and repeats. */
export function asMeshShape(s: Shape, mesh: Mesh): MeshShape {
  const keep: Record<string, unknown> = { ...s };
  for (const key of ["kind", "profile", "plane", "thickness", "radius", "radii", "ball", "path", "mesh", "offset", "cornerRadii", "roundAxis", "taper", "taperFrom", "cuts", "text", "glyphs"]) delete keep[key];
  if (s.kind === "profile" && s.path && !s.path.outer.closed) delete keep.stroke;   // an open path's stroke is its shape, not an outline
  return { ...(keep as Omit<MeshShape, "kind" | "mesh" | "offset">), id: s.id, kind: "mesh", mesh, offset: [0, 0, 0] };
}
/** Tapered drawn solids as plain meshes, for the tools that read a drawn shape as a straight extrusion (Pathfinder). */
export const bakeTaper = (shapes: Shape[]): Shape[] => shapes.map((s) => {
  if (s.kind !== "profile") return s;
  const { cuts: _c, faceFills, ...rest } = s;                                 // a merge redraws the faces: their cuts go, their colours stay by the way they face
  const whole: ProfileShape = { ...rest, ...(faceFills ? { faceFills: s.cuts ? faceFills.map(({ part: _p, ...f }) => f) : faceFills } : {}) };
  return s.taper ? asMeshShape(whole, baseMeshOf(whole)) : s.cuts ? whole : s;
});

const CLOSED = 0.005;                                                         // a face this small is a point
const shifted = (m: Mesh, o: V3): Mesh => {
  const mv = (p: V3) => add(p, o);
  return { faces: m.faces.map((f) => ({ ...f, outer: f.outer.map(mv), holes: f.holes.map((h) => h.map(mv)) })), corners: m.corners.map(([a, b]) => [mv(a), mv(b)]), ...wiresBy(m, mv) };
};
/** The solid before its taper, while the mesh is still that taper's result (a later merge, push or rounding ends it). */
export function liveTaper(s: MeshShape): NonNullable<MeshShape["taperFrom"]> | null {
  const f = s.taperFrom;
  if (!f || s.cornerRadii) return null;
  const pts = (m: Mesh) => m.faces.flatMap((q) => q.outer), a = pts(taperMesh(f.mesh, f.side, f.s)), b = pts(s.mesh);
  return a.length === b.length && a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1], p[2] - b[i][2]) < 1e-3) ? f : null;
}

/**
 * A taper drag: what is tapered (`lid` of a drawn solid, or `side` of the mesh `from`), the size it starts at (`s0`), the
 * screen direction that shrinks it and how much a pixel counts. `dir` is null when a point was pressed: the first move,
 * whichever way, opens it, and the way back closes it.
 */
export type TaperStart = { id: number; lid?: Lid; from: Mesh; side: FlatSide; start: V2; s0: number; dir: V2 | null; rate: number };
const CENTRE_PX = 6, AIM_PX = 3;

export function taperStart(s: Shape, P: Projector, toward: V3, p: V2): TaperStart | string {
  if (s.kind === "profile" && s.ball) return "Taper works on flat faces (a ball has none)";
  if (s.kind === "profile" && s.thickness <= 0.01) return "Taper needs a solid: give the shape some thickness first (Cmd + drag)";
  const now = baseMeshOf(s), hit = flatSideAt(now, P, toward, p);
  if (!hit) return "Taper: drag on a flat face of a solid";
  const is = (a: FlatSide) => hit !== "curved" && dot(a.n, hit.n) > 1 - 1e-3 && Math.abs(a.d - hit.d) < 1e-2;
  const begin = (from: Mesh, side: FlatSide, s0: number, onFace: boolean, lid?: Lid): TaperStart | string => {
    const c3 = sideCentre(from, side);
    if (!c3) return "Taper: that face has no area";
    const c = P(...c3) as V2, d: V2 = [c[0] - p[0], c[1] - p[1]], r0 = Math.hypot(...d);
    const reach = Math.max(8, ...from.faces.flatMap((f) => f.outer).filter(onSide(side)).map((q) => { const a = P(...q); return Math.hypot(a[0] - c[0], a[1] - c[1]); }));
    const dir: V2 | null = s0 < CLOSED ? null : r0 > CENTRE_PX ? [d[0] / r0, d[1] / r0] : [1, 0];
    return { id: s.id, lid, from, side, start: p, s0, dir, rate: onFace && r0 > CENTRE_PX ? s0 / r0 : 1 / reach };
  };
  if (s.kind === "profile") {
    const from = baseMeshOf({ ...s, taper: undefined }), size = (l: Lid) => s.taper?.[l] ?? 1;
    for (const l of ["top", "bottom"] as const) if (is(lidSide(s, l))) return begin(from, lidSide(s, l), size(l), true, l);
    // off the lids: a round wall, or any face once a lid is a point, takes hold of the tapered lid again
    const small: Lid = size("top") <= size("bottom") ? "top" : "bottom";
    if (s.taper && (hit === "curved" || size(small) < CLOSED)) return begin(from, lidSide(s, small), size(small), false, small);
  } else {
    const f = liveTaper(s);
    if (f) {
      const side = { n: f.side.n, d: f.side.d + dot(f.side.n, s.offset) }, onFace = is(side);
      if (onFace || hit === "curved" || f.s < CLOSED) return begin(shifted(f.mesh, s.offset), side, f.s, onFace);
    }
  }
  if (hit === "curved") return "Taper works on flat faces, not on a round side";
  return begin(now, hit, 1, true);
}
/** The drag with its direction set: from a point, the first few pixels say which way opens it. */
export function aimTaper(t: TaperStart, p: V2): TaperStart {
  const d: V2 = [t.start[0] - p[0], t.start[1] - p[1]], l = Math.hypot(...d);
  return t.dir || l < AIM_PX ? t : { ...t, dir: [d[0] / l, d[1] / l] };
}
/**
 * How big the face is for the pointer at `p`, along one direction only: moving the way that shrinks
 * stops at one point and stays there however far it goes; only moving back opens it, up to the untapered face.
 */
export function taperScale(t: TaperStart, p: V2): number {
  if (!t.dir) return t.s0;
  const moved = (p[0] - t.start[0]) * t.dir[0] + (p[1] - t.start[1]) * t.dir[1];
  const k = t.s0 - moved * t.rate;
  return k < CLOSED ? 0 : Math.min(1, k);                                      // almost closed is closed: a true point
}
/** The shape with the dragged face at `k` of its size; at 1 the taper is gone. */
export function tapered(s: Shape, t: TaperStart, k: number): Shape {
  if (t.lid && s.kind === "profile") {
    const { [t.lid]: _old, ...other } = s.taper ?? {}, taper = k < 1 ? { ...other, [t.lid]: k } : other, { taper: _t, ...plain } = s;
    return Object.keys(taper).length ? { ...plain, taper } : plain as ProfileShape;
  }
  return { ...asMeshShape(s, taperMesh(t.from, t.side, k)), taperFrom: { mesh: t.from, side: t.side, s: k } };
}
/** The plane a drawn shape's outline is shown and edited on: its top, or its base once the top is tapered. */
export const outlinePlane = (s: ProfileShape): Plane => ({ ...s.plane, o: add(s.plane.o, scale(s.plane.n, outlineLift(s))) });
export const outlineLift = (s: ProfileShape): number => (s.taper?.top !== undefined ? 0 : s.thickness);
