import type { V2 } from "../src/model/geom";
import { edgeShift, moveEdge } from "./edge-move";
import type { ProfileShape } from "./model";

/**
 * Direct Selection's edits: points picked across shapes move together by one
 * drag (by moving edges, never skewing), and the picked corners round together. Points are "id:index" of a profile's outline.
 */
export const pointKey = (id: number, i: number) => `${id}:${i}`;
export const pointsOf = (keys: ReadonlySet<string>, id: number): number[] =>
  [...keys].filter((k) => k.startsWith(id + ":")).map((k) => Number(k.slice(k.indexOf(":") + 1)));

/**
 * The outline after picked points are dragged by d (in the shape's plane), without ever skewing it:
 * points move by moving edges, each parallel to itself, as a corner drag does with the Selection tool.
 * - an edge with both ends picked moves (its neighbours stretch to meet it);
 * - a picked point on no such edge moves both its edges, so that corner follows the drag;
 * - every point picked moves every edge, which carries the whole outline along.
 * An edge that would fold the outline over stays put. `snap` rounds each edge's move to whole grid steps.
 */
export function movePoints(outer: readonly V2[], idx: readonly number[], d: V2, snap = 0): V2[] {
  const n = outer.length, on = new Set(idx), edges = new Set<number>();
  for (let j = 0; j < n; j++) if (on.has(j) && on.has((j + 1) % n)) edges.add(j);
  for (const i of on) {
    const prev = (i + n - 1) % n;
    if (!edges.has(prev) && !edges.has(i)) { edges.add(prev); edges.add(i); }
  }
  let ring = outer.map((q) => [q[0], q[1]] as V2);
  for (const j of edges) {
    let t = edgeShift(ring, j, d);
    if (snap > 0) t = Math.round(t / snap) * snap;
    ring = moveEdge(ring, j, t) ?? ring;
  }
  return ring;
}

/** The shape with these corners rounded to r, the others keeping theirs. */
export function roundPoints(s: ProfileShape, idx: readonly number[], r: number): ProfileShape {
  const radii = s.profile.outer.map((_, i) => s.radii?.[i] ?? s.radius), on = new Set(idx);
  return { ...s, radii: radii.map((x, i) => (on.has(i) ? Math.max(0, r) : x)) };
}

/** The shape without these points (and their radii); null when fewer than three would be left. */
export function removePoints(s: ProfileShape, idx: readonly number[]): ProfileShape | null {
  const off = new Set(idx), outer = s.profile.outer.filter((_, i) => !off.has(i));
  if (outer.length < 3) return null;
  return { ...s, profile: { ...s.profile, outer }, ...(s.radii ? { radii: s.radii.filter((_, i) => !off.has(i)) } : {}) };
}
