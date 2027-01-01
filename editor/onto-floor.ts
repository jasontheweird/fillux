import { expandRepeat } from "./repeat-expand";
import { axisTurn, rotateShapeBy } from "./rotate";
import type { Doc, Shape } from "./model";

/**
 * Drawings made while the editor only had the Front view (`look.front`) stand
 * on a wall. The builder now turns freely and always exports the 2D view, from above, so such a
 * drawing is laid on the floor when it is opened: a quarter turn back about X, which shows from above exactly what
 * showed from the front. Repeats run along the world's axes, so they are laid down as separate copies.
 */
const LAY_DOWN = axisTurn([1, 0, 0], Math.PI / 2);

export function ontoFloor(doc: Doc): Doc {
  if (!doc.look?.front) return doc;
  const { front: _f, ...look } = doc.look;
  let next = doc.nextId;
  const copies = new Map(doc.shapes.map((s) => [s.id, expandRepeat(s, () => next++)] as const));
  // a drawing on an object (isolation mode): copy i of it goes with copy i of the object
  const hosted = (s: Shape, i: number): Shape => (s.on === undefined ? s : { ...s, on: copies.get(s.on)?.[i]?.id ?? s.on });
  const shapes = doc.shapes.flatMap((s) => copies.get(s.id)!.map((c, i) => rotateShapeBy(hosted(c, i), LAY_DOWN, [0, 0, 0])));
  return { ...doc, shapes, nextId: next, look };
}
