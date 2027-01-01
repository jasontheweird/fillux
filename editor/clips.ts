import type { Projector } from "../src/core/iso";
import { dot, norm, type V3 } from "../src/model/geom";
import type { ClipNode } from "../src/model/fill";
import { chainOf, groupSelection, membersOf } from "./groups";
import { isLine, meshOf, type Doc, type Group, type ProfileShape, type Shape } from "./model";

/**
 * Clipping masks, as in Illustrator: Cmd+7 puts the selected shapes in a Clip Group whose topmost
 * shape is the mask: it is no longer drawn, and the others show only inside it. Opt+Cmd+7 releases them. A clip group is
 * a group with `clip`, the id of its mask, so selecting, moving, copying and nesting work as for any group.
 */
const maskOf = (doc: Doc, g: Group): Shape | undefined => {
  const s = g.clip === undefined ? undefined : doc.shapes.find((q) => q.id === g.clip);
  return s && !s.hidden && chainOf(doc, s.group).includes(g.id) ? s : undefined;
};
const clipGroups = (doc: Doc): Group[] => (doc.groups ?? []).filter((g) => maskOf(doc, g));
/** The shapes that are masks now. */
export const maskIds = (doc: Doc): Set<number> => new Set(clipGroups(doc).map((g) => g.clip!));
/** The clip groups round a shape, the outermost first. */
export const clipsRound = (doc: Doc, s: Shape): Group[] => { const live = clipGroups(doc); return live.length ? chainOf(doc, s.group).reverse().flatMap((id) => live.filter((g) => g.id === id)) : []; };

/**
 * A mask given thickness is a solid with its artwork on one lid, as a coin with a picture. The solid is drawn, and the artwork shows inside that lid only, while the lid is seen.
 */
const solidMask = (s: ProfileShape) => s.thickness > 0.01 && !s.ball;
const SQUARE = 0.999;
/** The level of the lid the artwork lies on, along the mask's normal: the nearest to it; with none, the one facing the viewer. */
function lidLevel(doc: Doc, g: Group, m: ProfileShape, toward: V3): { at: number; top: boolean } {
  const { n, o } = m.plane, base = dot(n, o), art = doc.shapes.find((s) => s.id !== m.id && s.kind === "profile" && chainOf(doc, s.group).includes(g.id) && Math.abs(dot(s.plane.n, n)) > SQUARE) as ProfileShape | undefined;
  const top = art ? dot(n, art.plane.o) - base > m.thickness / 2 : dot(n, toward) > 0;
  return { at: base + (top ? m.thickness : 0), top };
}
/** The lid of a solid mask on screen (`d`: empty while it is turned away), or null for a flat one. */
export function lidOf(doc: Doc, g: Group, P: Projector, toward: V3): { d: string } | null {
  const m = maskOf(doc, g);
  if (m?.kind !== "profile" || !solidMask(m)) return null;
  const { n } = m.plane, { at, top } = lidLevel(doc, g, m, toward);
  if (dot(n, toward) * (top ? 1 : -1) <= 1e-6) return { d: "" };
  const faces = meshOf(m).faces.filter((f) => Math.abs(dot(norm(f.n), n)) > SQUARE && Math.abs(dot(n, f.outer[0]) - at) < 1e-2);
  return { d: faces.flatMap((f) => [f.outer, ...f.holes]).map((r) => "M" + r.map((p) => P(...p).slice(0, 2).map((v) => Math.round(v * 100) / 100).join(" ")).join("L") + "Z").join("") };
}
/** What rides on a mask's lid when its thickness changes: its artwork, unless that lies on the side that stays. */
export function ridersOf(doc: Doc, mask: ProfileShape, toward: V3): number[] {
  return clipGroups(doc).filter((g) => g.clip === mask.id).flatMap((g) => {
    const up = solidMask(mask) ? lidLevel(doc, g, mask, toward).top : dot(mask.plane.n, toward) > 0;
    return up ? membersOf(doc, g.id).filter((id) => id !== mask.id) : [];
  });
}

/** Make: the document with the mask made, or why it cannot be. */
export function makeClip(doc: Doc, ids: ReadonlySet<number>): Doc | string {
  const picked = doc.shapes.filter((s) => ids.has(s.id)), top = picked[picked.length - 1];
  if (picked.length < 2) return "Clipping mask: select the artwork and, on top of it, the shape to mask it with.";
  const whole = chainOf(doc, top.group).map((id) => ({ id, m: membersOf(doc, id) })).filter((g) => g.m.every((i) => ids.has(i)));
  if (whole.some((g) => g.m.length === picked.length && clipGroups(doc).some((c) => c.id === g.id))) return "This is a clipping mask already: ⌃⌥7 releases it.";
  if (whole.some((g) => g.m.length > 1 && g.m.length < picked.length)) return "Clipping mask: the top object is a group; put one shape or one text on top.";
  if (isLine(top) || (top.kind === "profile" && top.path && !top.path.outer.closed)) return "Clipping mask: the top object has no inside; put a closed shape or a text on top.";
  const next = groupSelection(doc, ids), made = next.nextId - 1;
  return { ...next, groups: next.groups!.map((g) => (g.id === made ? { ...g, name: "Clip Group", clip: top.id } : g)) };
}
/** Release: the outermost clip group round each selected shape taken apart, its shapes back on their own; null when there is none. */
export function releaseClip(doc: Doc, ids: ReadonlySet<number>): Doc | null {
  const gone = new Set(doc.shapes.filter((s) => ids.has(s.id)).flatMap((s) => clipsRound(doc, s).slice(0, 1).map((g) => g.id)));
  if (!gone.size) return null;
  const up = (id: number | undefined): number | undefined => (id !== undefined && gone.has(id) ? up(doc.groups!.find((g) => g.id === id)?.parent) : id);
  const groups = doc.groups!.filter((g) => !gone.has(g.id)).map(({ parent, ...g }) => { const p = up(parent); return p === undefined ? g : { ...g, parent: p }; });
  const shapes = doc.shapes.map((s) => { if (s.group === undefined || !gone.has(s.group)) return s; const { group, ...rest } = s, g = up(group); return (g === undefined ? rest : { ...rest, group: g }) as Shape; });
  return { ...doc, shapes, groups };
}

/**
 * The parts to draw, far to near, as a tree: what is in a clip group comes together where its nearest part was, and the
 * masks themselves are left out. `order` holds part numbers, `shapeOf` the shape of each, `lid` the lid of a group whose
 * mask is a solid (lidOf): that solid is drawn too, under the artwork.
 */
export function clipTree(doc: Doc, order: readonly number[], shapeOf: (part: number) => Shape | undefined, lid: (g: Group) => { d: string } | null = () => null): ClipNode[] {
  const masks = maskIds(doc);
  if (!masks.size) return order.map((part) => ({ part }));
  const items = order.flatMap((part) => { const s = shapeOf(part); return s && masks.has(s.id) ? [] : [{ part, round: s ? clipsRound(doc, s) : [] }]; });
  const build = (of: typeof items, depth: number): ClipNode[] => of.flatMap((it, k): ClipNode[] => {
    const g = it.round[depth];
    if (!g) return [{ part: it.part }];
    const mine = of.filter((q) => q.round[depth]?.id === g.id);
    if (mine[mine.length - 1] !== of[k]) return [];                             // the group goes where its nearest part is
    const top = lid(g);
    return [{ group: g.id, name: g.name ?? "Clip Group", masks: order.filter((p) => shapeOf(p)?.id === g.clip), kids: top?.d === "" ? [] : build(mine, depth + 1), ...(top ? { lid: top.d } : {}) }];
  });
  return build(items, 0);
}
