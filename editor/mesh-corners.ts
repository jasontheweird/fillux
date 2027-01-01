import type { Projector } from "../src/core/iso";
import { inPolygon, add, dot, type Plane, type V2, type V3 } from "../src/model/geom";
import type { FaceHit } from "./box-face";
import { alongAxis, cornerKey, cornerLimits, layersOf, outOf, type RoundAxis } from "./mesh-round";
import { isLine, meshOf, screenToPlane, type MeshShape, type ProfileShape } from "./model";
import { cornerHandles, type Corner } from "./screen-handles";

/**
 * The round widgets of a stepped solid (mesh-round.ts), as boxes have them: one per corner seen along
 * its round axis (upright corners for z), at the top of the highest layer that has it. Drag one to round that corner through every layer; Shift: every corner.
 */
export type MeshCorner = Corner & { key: string; top: Plane };
const UP: V3 = [0, 0, 1], MIN_SIDE = 1;                                 // world units

export function meshCornerHandles(s: MeshShape, P: Projector): MeshCorner[] {
  const axis = s.roundAxis ?? "z", layers = isLine(s) ? null : layersOf(alongAxis(s.mesh, axis));
  if (!layers) return [];
  // the layers are worked out with the axis as z; their planes go back to the world the same way
  const back = outOf(axis), U = back([1, 0, 0]), V = back([0, 1, 0]), N = back(UP);
  const seen = new Map<string, MeshCorner>();
  for (const l of [...layers].reverse()) for (const piece of l.pieces) {
    const plane: Plane = { o: add(s.offset, back([0, 0, l.z0])), u: U, v: V, n: N };
    const layer: ProfileShape = { id: s.id, kind: "profile", profile: piece, plane, thickness: l.z1 - l.z0, radius: 0, radii: piece.outer.map(([x, y]) => s.cornerRadii?.[cornerKey(x, y)] ?? 0) };
    const top: Plane = { ...plane, o: add(plane.o, N, l.z1 - l.z0) };
    const r = piece.outer, side = (i: number, j: number) => Math.hypot(r[j][0] - r[i][0], r[j][1] - r[i][1]);
    for (const c of cornerHandles(layer, P)) {
      // a point between two very short sides is a step of a curve already there (or a sliver), not a corner to round
      const n = r.length, i = c.index;
      if (Math.min(side((i + n - 1) % n, i), side(i, (i + 1) % n)) < MIN_SIDE) continue;
      const key = cornerKey(...c.corner);
      if (!seen.has(key)) seen.set(key, { ...c, key, top });
    }
  }
  return [...seen.values()];
}

/** The solid with one corner (or, `all`, every corner) at the radius the pointer sets, read along the corner's bisector. */
export function meshRoundTo(s: MeshShape, c: MeshCorner, keys: readonly string[], all: boolean, P: Projector, p: V2): MeshShape {
  const b = screenToPlane(P, c.top, ...p);
  if (!b) return s;
  const t = (b[0] - c.corner[0]) * c.dir[0] + (b[1] - c.corner[1]) * c.dir[1] - c.gap, r = Math.max(0, t * c.sinHalf);
  return withRadii(s, all ? keys : [c.key], r);
}
/** The solid with these corners at radius r, each no further than every layer it is in lets it (cornerLimits). */
export function withRadii(s: MeshShape, keys: readonly string[], r: number): MeshShape {
  const layers = layersOf(alongAxis(s.mesh, s.roundAxis ?? "z")), limits = layers ? cornerLimits(layers) : new Map<string, number>();
  const radii = { ...(s.cornerRadii ?? {}) };
  for (const k of keys) radii[k] = Math.min(r, limits.get(k) ?? r);
  return { ...s, cornerRadii: radii };
}

/**
 * The flat face of a cut or merged solid under a screen point (the nearest turned to the viewer), as for a box: it
 * lights up, and a click makes it the face whose corners round (its axis becomes the solid's round axis). A curved
 * face (a rounded corner's) is none.
 */
export function meshFaceAt(s: MeshShape, P: Projector, toward: V3, p: V2): FaceHit | null {
  let best: { depth: number; outer: V3[]; n: V3 } | null = null;
  for (const f of meshOf(s).faces) {
    if (dot(f.n, toward) <= 1e-6 || f.outer.length < 3) continue;
    const depth = f.outer.reduce((t, q) => t + dot(q, toward), 0) / f.outer.length;
    if (inPolygon(f.outer.map((q) => P(...q) as V2), p) && (!best || depth > best.depth)) best = { depth, outer: f.outer, n: f.n };
  }
  if (!best) return null;
  const l = Math.hypot(...best.n) || 1, axis = ([0, 1, 2] as const).find((a) => Math.abs(best!.n[a] / l) > 0.999);
  return axis === undefined ? null : { id: s.id, face: { axis, side: best.n[axis] > 0 ? 1 : -1 }, poly: best.outer.map((q) => P(...q) as V2), n: best.n };
}

/** A click on a face (axis 0, 1, 2): that face's corners round from now on; the rounding round the old axis comes off. */
export function roundFace(s: MeshShape, axis: 0 | 1 | 2): { shape: MeshShape; say: string } {
  const to: RoundAxis = (["x", "y", "z"] as const)[axis];
  if ((s.roundAxis ?? "z") === to) return { shape: s, say: "Drag a small circle to round this face's corners (A: just the corners you pick)." };
  if (!layersOf(alongAxis(s.mesh, to))) return { shape: s, say: "This solid has slanted faces that way: its corners cannot round from this face." };
  const had = Object.values(s.cornerRadii ?? {}).some((r) => r > 0), { cornerRadii: _r, roundAxis: _a, ...rest } = s;
  return { shape: to === "z" ? rest : { ...rest, roundAxis: to }, say: had ? "This face's corners round now (one face at a time: the other rounding was taken off)." : "Drag the small circles to round this face's corners." };
}
