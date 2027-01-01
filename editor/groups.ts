import type { Doc, Group, Shape } from "./model";

/**
 * Groups, as in Illustrator: Cmd+G puts the selected shapes in a group, Cmd+Shift+G takes the
 * outermost group round them apart, and groups can sit inside groups. A click on the canvas selects the whole
 * outermost group round a shape; a group selected whole is what the Animate box animates (as one block, rig.ts).
 * A shape knows its innermost group (`group`), a group the one round it (`parent`).
 */
const groupsOf = (doc: Doc) => doc.groups ?? [];
const byId = (doc: Doc, id: number | undefined) => (id === undefined ? undefined : groupsOf(doc).find((g) => g.id === id));

/** The groups round a shape (or round a group, starting with itself), innermost first. */
export function chainOf(doc: Doc, start: number | undefined): number[] {
  const out: number[] = [];
  for (let g = byId(doc, start); g && !out.includes(g.id); g = byId(doc, g.parent)) out.push(g.id);
  return out;
}
/** The outermost group round a shape, if any. */
export const topGroupOf = (doc: Doc, s: Shape): number | undefined => chainOf(doc, s.group).pop();
/** The ids of every shape inside a group, however deep. */
export const membersOf = (doc: Doc, gid: number): number[] => doc.shapes.filter((s) => chainOf(doc, s.group).includes(gid)).map((s) => s.id);
/** What a click on a shape selects: its whole outermost group, or just the shape. */
export function clickSet(doc: Doc, id: number): Set<number> {
  const s = doc.shapes.find((q) => q.id === id), top = s && topGroupOf(doc, s);
  return new Set(top === undefined ? [id] : membersOf(doc, top));
}
/** The group the selection is, when it is exactly the shapes of one group (the outermost such group). */
export function selectedGroup(doc: Doc, ids: ReadonlySet<number>): Group | null {
  if (!ids.size) return null;
  const first = doc.shapes.find((s) => ids.has(s.id));
  if (!first) return null;
  for (const gid of chainOf(doc, first.group).reverse()) {
    const m = membersOf(doc, gid);
    if (m.length === ids.size && m.every((i) => ids.has(i))) return byId(doc, gid) ?? null;
  }
  return null;
}

/**
 * The selected shapes put in a new group. A group whose shapes are all selected goes in whole (nested); the new group
 * sits in the group that held them all, if one did. Its shapes come together in the layer order, at the topmost one.
 */
export function groupSelection(doc: Doc, ids: ReadonlySet<number>): Doc {
  const picked = doc.shapes.filter((s) => ids.has(s.id));
  if (!picked.length) return doc;
  const id = doc.nextId;
  // each selected shape goes in through the outermost of its groups that is wholly selected, or on its own
  const whole = (gid: number) => membersOf(doc, gid).every((i) => ids.has(i));
  const itemOf = (s: Shape): { group?: number } => { const g = chainOf(doc, s.group).filter(whole).pop(); return g === undefined ? {} : { group: g }; };
  const items = picked.map(itemOf), wholeGroups = new Set(items.flatMap((it) => (it.group === undefined ? [] : [it.group])));
  const parentOf = (s: Shape, it: { group?: number }) => (it.group === undefined ? s.group : byId(doc, it.group)?.parent);
  const parents = new Set(picked.map((s, i) => parentOf(s, items[i])));
  const parent = parents.size === 1 ? [...parents][0] : undefined;
  const groups = [...groupsOf(doc).map((g) => (wholeGroups.has(g.id) ? { ...g, parent: id } : g)), { id, ...(parent !== undefined ? { parent } : {}) }];
  const top = Math.max(...picked.map((s) => doc.shapes.indexOf(s)));
  const moved = picked.map((s, i) => (items[i].group === undefined ? { ...s, group: id } : s));
  const below = doc.shapes.slice(0, top + 1).filter((s) => !ids.has(s.id)), above = doc.shapes.slice(top + 1);
  return { ...doc, shapes: [...below, ...moved, ...above], groups, nextId: id + 1 };
}

/** The outermost group round each selected shape taken apart: what it held moves up to the group round it. */
export function ungroupSelection(doc: Doc, ids: ReadonlySet<number>): Doc {
  const gone = new Set(doc.shapes.flatMap((s) => { const t = ids.has(s.id) ? topGroupOf(doc, s) : undefined; return t === undefined ? [] : [t]; }));
  if (!gone.size) return doc;
  const up = (gid: number | undefined) => (gid !== undefined && gone.has(gid) ? byId(doc, gid)?.parent : gid);
  const groups = groupsOf(doc).filter((g) => !gone.has(g.id)).map((g) => { const p = up(g.parent); const { parent: _p, ...rest } = g; return p === undefined ? rest : { ...rest, parent: p }; });
  const shapes = doc.shapes.map((s) => { if (!gone.has(s.group as number)) return s; const g = up(s.group); const { group: _g, ...rest } = s; return (g === undefined ? rest : { ...rest, group: g }) as Shape; });
  return { ...doc, shapes, groups };
}

/** The document without groups that hold no shape any more (after deleting shapes). */
export function pruneGroups(doc: Doc): Doc {
  if (!doc.groups?.length) return doc;
  const live = doc.groups.filter((g) => membersOf(doc, g.id).length > 0);
  return live.length === doc.groups.length ? doc : { ...doc, groups: live };
}

/**
 * Copies of shapes (Alt-drag, paste) added on top, with their groups: a group whose shapes are all copied is copied too
 * (a duplicated group is a new group, nested as before); a shape copied alone stays in the group it was in. `from`: the
 * document they were copied from, as it was then (the clipboard: after a cut, its groups are gone from `doc`).
 */
export function addCopies(doc: Doc, originals: readonly Shape[], place: (s: Shape) => Shape, from: Doc = doc): { doc: Doc; ids: number[] } {
  let next = doc.nextId;
  const copied = new Set(originals.map((s) => s.id)), groups = [...groupsOf(doc)], clones = new Map<number, number>();
  const whole = (gid: number) => { const m = membersOf(from, gid); return m.length > 0 && m.every((i) => copied.has(i)); };
  const cloneOf = (gid: number): number => {
    const done = clones.get(gid);
    if (done !== undefined) return done;
    const g = byId(from, gid)!, id = next++;
    clones.set(gid, id);
    const parent = g.parent !== undefined && whole(g.parent) ? cloneOf(g.parent) : byId(doc, g.parent)?.id;
    groups.push({ id, ...(g.name ? { name: g.name } : {}), ...(g.anims ? { anims: g.anims } : {}), ...(g.clip !== undefined ? { clip: g.clip } : {}), ...(parent !== undefined ? { parent } : {}) });
    return id;
  };
  const made = originals.map((s) => {
    const w = chainOf(from, s.group).find(whole), group = w !== undefined ? cloneOf(w) : byId(doc, s.group) ? s.group : undefined;
    const { group: _g, ...rest } = JSON.parse(JSON.stringify(s)) as Shape;
    return place({ ...rest, id: next++, ...(group !== undefined ? { group } : {}) } as Shape);
  });
  // a copied drawing sits on the copy of its object (decals.ts), when that object was copied with it
  const newIds = new Map(originals.map((s, i) => [s.id, made[i].id]));
  const copies = made.map((c) => (c.on !== undefined && newIds.has(c.on) ? { ...c, on: newIds.get(c.on)! } : c));
  // a copied clip group is masked by the copy of its mask (clips.ts)
  const fromNew = new Set(clones.values()), masked = groups.map((g) => (g.clip !== undefined && fromNew.has(g.id) && newIds.has(g.clip) ? { ...g, clip: newIds.get(g.clip)! } : g));
  return { doc: { ...doc, shapes: [...doc.shapes, ...copies], groups: masked, nextId: next }, ids: copies.map((c) => c.id) };
}
/** A group's name in lists: its own, or "Group n" by its place among the groups. */
export const groupLabel = (doc: Doc, g: Group) => g.name ?? `Group ${groupsOf(doc).indexOf(g) + 1}`;
