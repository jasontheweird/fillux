import { dot, meshPoints, norm, scale, type V3 } from "../src/model/geom";
import { ridersOf } from "./clips";
import { facingOf } from "./decals";
import { chainOf, membersOf } from "./groups";
import { LIFT } from "./isolate";
import { meshOf, translate, type Doc, type ProfileShape, type Shape } from "./model";

/**
 * What lies on a side of an object goes with that side when it moves. `lift`: what one left below the side by an older drag
 * needs to come back onto it.
 */
export type Rider = { shape: Shape; lift: number };
const SAME_WAY = 0.999;

/** The shapes on the side of `host` that faces `out`, at `level` along it, with all that goes with them. */
export function ridersOn(doc: Doc, host: number, out: V3, level: number): Rider[] {
  const n = norm(out), lifts = new Map<number, number>();
  const take = (id: number, lift: number): void => {
    if (id === host || lifts.has(id)) return;
    lifts.set(id, lift);
    for (const g of doc.groups ?? []) if (g.clip === id && chainOf(doc, doc.shapes.find((s) => s.id === id)?.group).includes(g.id)) membersOf(doc, g.id).forEach((i) => take(i, lift));
    for (const s of doc.shapes) if (s.on === id) take(s.id, lift);             // a drawing on a drawing
  };
  for (const s of doc.shapes) {
    if (s.on !== host) continue;
    if (s.kind === "profile") {
      if (-dot(norm(facingOf(s)), n) < SAME_WAY) continue;                     // on another side
      const at = dot(n, s.plane.o);
      take(s.id, at < level - 1e-3 ? level + LIFT - at : 0);
    } else if (Math.min(...meshPoints(meshOf(s)).map((p) => dot(n, p))) > level - 2 * LIFT) take(s.id, 0);
  }
  return doc.shapes.flatMap((s) => (lifts.has(s.id) ? [{ shape: s, lift: lifts.get(s.id)! }] : []));
}

/** What goes up with a shape given thickness: what lies on its far lid, and the artwork it masks (clips.ts). */
export function ridersUp(doc: Doc, s: ProfileShape, toward: V3): Rider[] {
  const n = norm(s.plane.n), on = ridersOn(doc, s.id, n, dot(n, s.plane.o) + s.thickness), has = new Set(on.map((r) => r.shape.id)), masked = new Set(ridersOf(doc, s, toward));
  return [...on, ...doc.shapes.filter((q) => masked.has(q.id) && !has.has(q.id)).map((shape) => ({ shape, lift: 0 }))];
}

/** The document's shapes with the riders, as they were when the drag began, `by` further along `out`. */
export function carry(shapes: readonly Shape[], riders: readonly Rider[], out: V3, by: number): Shape[] {
  const n = norm(out), at = new Map(riders.map((r) => [r.shape.id, translate(r.shape, scale(n, by + r.lift))]));
  return shapes.map((s) => at.get(s.id) ?? s);
}
