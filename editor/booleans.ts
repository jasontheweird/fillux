import { add, dot, sub, type V2, type V3 } from "../src/model/geom";
import { meshOf, type MeshShape, type ProfileShape, type Shape } from "./model";
import { csg } from "./csg";
import { boolean, regions } from "./path-ops";
import { pathInPlane, shapeFromPath } from "./path-shape";

/** Merge, cut (the back shape minus the ones in front), keep the overlap, or keep what does not overlap. */
export type BoolOp = "unite" | "minus" | "intersect" | "exclude";

/**
 * 2D: the flat outlines of shapes on one plane, combined like Illustrator's Pathfinder. The result keeps the back
 * shape's plane, thickness and corner radius. Shapes on different planes are refused with a reason.
 */
export function booleans2d(op: BoolOp | "divide", shapes: Shape[], nextId: () => number): Shape[] | string {
  const ps = shapes.filter((s): s is ProfileShape => s.kind === "profile");
  if (ps.length !== shapes.length) return "2D merge works on drawn shapes only; use the 3D buttons for merged solids.";
  const base = ps[0], pl = base.plane;
  for (const s of ps.slice(1)) {
    if (Math.abs(Math.abs(dot(s.plane.n, pl.n)) - 1) > 1e-6 || Math.abs(dot(sub(s.plane.o, pl.o), pl.n)) > 0.5)
      return "These shapes are not on one plane. Move them onto the same plane, or use the 3D buttons.";
  }
  // on Bézier paths (path-ops.ts, paper.js): curves stay curves with handles, as in Illustrator's Pathfinder
  const paths = ps.map((s) => pathInPlane(s, pl));
  const res = op === "divide" ? regions(paths).flatMap((r) => r.shapes) : boolean(op, paths);
  if (!res.length) return "Nothing is left after that operation.";
  return res.map((p) => shapeFromPath(p, pl, base, nextId()));
}

/** 3D: solids merged or cut by their volumes. The first selected solid is the one cut. Flat shapes become solids first. */
export function booleans3d(op: BoolOp, shapes: Shape[], nextId: () => number): Shape[] | string {
  const solid = solidify(shapes);
  if (typeof solid === "string") return solid;
  const meshes = solid.map(meshOf);
  let m = meshes[0];
  for (const b of meshes.slice(1)) {
    // Exclude keeps what only one of them covers: (a + b) - (a x b)
    m = op === "exclude" ? csg("subtract", csg("union", m, b), csg("intersect", m, b))
      : csg(op === "unite" ? "union" : op === "minus" ? "subtract" : "intersect", m, b);
  }
  if (!m.faces.length) return "Nothing is left after that operation.";
  const zero: V3 = [0, 0, 0];
  return [{ id: nextId(), kind: "mesh", mesh: m, offset: add(zero, zero), ghost: shapes[0].ghost } as MeshShape];
}

/**
 * One set of buttons for both: shapes that are profiles on one plane with one thickness are combined in 2D (the result
 * stays editable: radius, thickness); anything else in 3D, so a flat shape merged into a solid comes out solid.
 */
export function booleansAuto(op: BoolOp | "divide", shapes: Shape[], nextId: () => number): Shape[] | string {
  if (isFlatSet(shapes)) return booleans2d(op, shapes, nextId);
  return op === "divide" ? "Divide works on flat shapes on one plane (2D)." : booleans3d(op, shapes, nextId);
}

/** Profiles on one plane, all of one thickness: what the 2D tools handle. */
export function isFlatSet(shapes: Shape[]): boolean {
  const ps = shapes.filter((s): s is ProfileShape => s.kind === "profile");
  if (ps.length !== shapes.length || !ps.length || ps.some((s) => s.ball)) return false;   // a ball is round, not an outline pushed up
  const pl = ps[0].plane;
  return ps.every((s) => Math.abs(s.thickness - ps[0].thickness) < 1e-6 && Math.abs(Math.abs(dot(s.plane.n, pl.n)) - 1) < 1e-6 && Math.abs(dot(sub(s.plane.o, pl.o), pl.n)) <= 0.5);
}

/**
 * Flat shapes given a thickness so they can join solids: as tall as the selected solids reach from the flat shape's
 * plane, so a shape drawn on the floor next to a box rises to the box's height (an even, balanced default rather than
 * an arbitrary one). If the solids lie on the other side of the plane, the shape grows that way.
 */
export function solidify(shapes: Shape[]): Shape[] | string {
  const solids = shapes.filter((s) => s.kind === "mesh" || s.thickness > 0.01);
  const pts = solids.flatMap((s) => meshOf(s).faces.flatMap((f) => f.outer));
  if (shapes.some((s) => s.kind === "profile" && s.thickness <= 0.01) && !pts.length)
    return "These flat shapes are not on one plane: give one of them a thickness (Cmd + drag) first.";
  return shapes.map((s) => {
    if (s.kind !== "profile" || s.thickness > 0.01) return s;
    const ds = pts.map((p) => dot(sub(p, s.plane.o), s.plane.n)), up = Math.max(...ds), down = -Math.min(...ds);
    if (up > 0.01 && up >= down) return { ...s, thickness: up };
    if (down <= 0.01) return { ...s, thickness: Math.max(up, down) };
    // the solids are below: flip the plane (u and v swap so u x v stays the normal) and grow that way
    const pl = s.plane, flipped = { o: pl.o, u: pl.v, v: pl.u, n: [-pl.n[0], -pl.n[1], -pl.n[2]] as V3 };
    const swap = (r: V2[]) => r.map(([a, b]) => [b, a] as V2);
    return { ...s, plane: flipped, profile: { outer: swap(s.profile.outer), holes: s.profile.holes.map(swap) }, thickness: down };
  });
}
