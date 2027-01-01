import polygonClipping from "polygon-clipping";
import { inPolygon, dot, type Mesh, type V2, type V3 } from "../src/model/geom";
import type { Projector } from "../src/core/iso";

/**
 * Picking a face of any solid to colour it. A smooth surface (the facets of a round side or a rounded corner) is picked whole: it is
 * filled as one face (fill.ts smoothSurfaces), so it is coloured as one.
 */
export type SurfacePick = { n: V3; part?: string; polys: V2[][] };
/** A side: by the way it faces, and by name on a cut solid (two parts of one flat face face the same way). */
export type SideRef = { n: V3; part?: string };

const same = (a: V3, b: V3) => dot(a, b) > 0.99 * Math.hypot(...a) * Math.hypot(...b);
/** The visible outline of the piece face `i` belongs to (`keys`: fill.ts pieceKeys, what is filled as one), on screen: one
 * shape, not its facets (a rounded side lit up in strips looked like many shapes). */
function polysOf(mesh: Mesh, i: number, P: Projector, toward: V3, keys: readonly string[]): V2[][] {
  const at = (r: readonly V3[]) => r.map((q) => { const [x, y] = P(...q); return [Math.round(x * 1e3) / 1e3, Math.round(y * 1e3) / 1e3] as V2; });
  const facets = mesh.faces.flatMap((f, k) => (keys[k] === keys[i] && dot(f.n, toward) > 1e-6 ? [[at(f.outer), ...f.holes.map(at)]] : []));
  if (facets.length < 2) return facets.flat();
  try { return polygonClipping.union(facets[0], ...facets.slice(1)).flat() as V2[][]; } catch { return facets.flat(); }   // degenerate facets: as they are
}
/** The surface under a screen point (the nearest facet turned to the viewer), or null. */
export function surfaceAt(mesh: Mesh, P: Projector, toward: V3, p: V2, keys: readonly string[]): SurfacePick | null {
  let best = -1, bestDepth = -Infinity;
  mesh.faces.forEach((f, i) => {
    if (dot(f.n, toward) <= 1e-6 || f.outer.length < 3) return;
    const depth = f.outer.reduce((t, q) => t + dot(q, toward), 0) / f.outer.length;
    if (depth > bestDepth && inPolygon(f.outer.map((q) => P(...q) as V2), p)) { best = i; bestDepth = depth; }
  });
  return best < 0 ? null : { n: mesh.faces[best].n, ...(mesh.faces[best].part ? { part: mesh.faces[best].part } : {}), polys: polysOf(mesh, best, P, toward, keys) };
}
/** The surface holding the facet whose normal is `n`, on screen ([] when turned away), or null when there is none. */
export function surfaceOf(mesh: Mesh, side: SideRef, P: Projector, toward: V3, keys: readonly string[]): V2[][] | null {
  const i = mesh.faces.findIndex((f) => (side.part ? f.part === side.part : same(f.n, side.n)));
  return i < 0 ? null : polysOf(mesh, i, P, toward, keys);
}
/** True when two directions are sides of one piece: a colour given to one is the other's too. */
export function samePiece(mesh: Mesh, keys: readonly string[], a: SideRef, b: SideRef): boolean {
  const of = (q: SideRef) => new Set(mesh.faces.flatMap((f, i) => ((q.part ? f.part === q.part : same(f.n, q.n)) ? [keys[i]] : [])));
  const ka = of(a);
  return (!a.part && !b.part && same(a.n, b.n)) || [...of(b)].some((k) => ka.has(k));
}
