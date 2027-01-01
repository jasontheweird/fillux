import { chainOf, membersOf, pruneGroups } from "./groups";
import { isLine, type Doc, type Shape } from "./model";
import { copiesOf, stagesOf } from "./repeat";

/**
 * Layers: the document's shapes in order, later = on top. Arrange moves the selected ones through
 * that order (Illustrator's Cmd+] / Cmd+[ and, with Shift, to the very front / back); the order decides which of two
 * shapes on the same plane covers the other. Solids at different depths are still drawn by their true depth.
 */
export type Arrange = "forward" | "backward" | "front" | "back";

export function arrangeShapes(shapes: readonly Shape[], ids: ReadonlySet<number>, how: Arrange): Shape[] {
  const picked = shapes.filter((s) => ids.has(s.id)), rest = shapes.filter((s) => !ids.has(s.id));
  if (how === "front") return [...rest, ...picked];
  if (how === "back") return [...picked, ...rest];
  // one step: each selected shape swaps with the unselected neighbour on that side (nearest to the move first)
  const out = [...shapes], up = how === "forward";
  const order = up ? [...out.keys()].reverse() : [...out.keys()];
  for (const i of order) {
    const j = up ? i + 1 : i - 1;
    if (!ids.has(out[i].id) || j < 0 || j >= out.length || ids.has(out[j].id)) continue;
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A row of the Layers box: a shape, or a group with all it holds. */
export type LayerRef = { shape: number } | { group: number };
/**
 * A row dropped on another (Layers box): just above or below it, in the same group as it; or inside a group, as its top
 * row. A group moves as one layer. The document as it was when the drop makes no sense (a group into itself).
 */
export function dropLayer(doc: Doc, what: LayerRef, at: LayerRef, where: "above" | "below" | "inside"): Doc {
  const idsOf = (q: LayerRef) => new Set("shape" in q ? [q.shape] : membersOf(doc, q.group)), moving = idsOf(what), target = idsOf(at);
  const groupOf = (id: number) => (doc.groups ?? []).find((g) => g.id === id);
  const parent = where === "inside" && "group" in at ? at.group : "shape" in at ? doc.shapes.find((s) => s.id === at.shape)?.group : groupOf(at.group)?.parent;
  if (!moving.size || !target.size || ("shape" in what && "shape" in at && what.shape === at.shape)) return doc;
  if ("group" in what && (("group" in at && at.group === what.group) || chainOf(doc, parent).includes(what.group))) return doc;
  const rest = doc.shapes.filter((s) => !moving.has(s.id)), places = rest.flatMap((s, i) => (target.has(s.id) ? [i] : []));
  if (!places.length) return doc;                                              // the only shape of a group dropped on that group
  const k = where === "below" ? places[0] : places[places.length - 1] + 1;     // later in the list = higher on the stack
  const into = <T extends object>(q: T, key: "group" | "parent"): T => { const { [key]: _old, ...own } = q as Record<string, unknown>; return (parent === undefined ? own : { ...own, [key]: parent }) as T; };
  const moved = doc.shapes.filter((s) => moving.has(s.id)).map((s) => ("shape" in what ? into(s, "group") : s));
  const groups = doc.groups?.map((g) => ("group" in what && g.id === what.group ? into(g, "parent") : g));
  return pruneGroups({ ...doc, shapes: [...rest.slice(0, k), ...moved, ...rest.slice(k)], ...(groups ? { groups } : {}) });
}

const CURVE_POINTS = 16;
/** The name a layer shows: its own, or what it is and its number. */
export function layerName(s: Shape): string {
  const n = copiesOf(stagesOf(s)), times = n > 1 ? ` ×${n}` : "";
  return baseName(s) + times;
}
/** The name without the copy count: what renaming starts from. */
export function baseName(s: Shape): string {
  if (s.name) return s.name;
  // a curve has many points (an ellipse is drawn as a fine polygon); a few points mean straight sides
  const n = s.kind === "profile" ? s.profile.outer.length : 0, solid = s.kind === "profile" && s.thickness > 0.01;
  const what = isLine(s) ? "Line" : s.kind === "mesh" ? "Solid" : s.ball ? "Ball" : n === 4 ? (solid ? "Box" : "Rectangle") : n <= CURVE_POINTS ? (solid ? "Block" : "Polygon") : solid ? "Cylinder" : "Ellipse";
  return `${what} ${s.id}`;
}
