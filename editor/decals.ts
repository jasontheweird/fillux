import { dot, type V3 } from "../src/model/geom";

/**
 * Drawings on a face of an object (isolation mode, isolate.ts) carry `on`: the object they sit on. Sorting parts by
 * their middles fails for them: a small drawing near the far edge of a tilted face is "behind" the object's middle and
 * was painted under it. So a drawing is painted right after its object, and not at all while that face is turned away
 * (a flat shape shows from both sides, so it would show through the object).
 */
/** `copy`: which repeat copy this part is (a drawing on copy i of a repeated object sits on that copy). */
export type DecalItem = { id: number; on?: number; facing?: V3; copy?: number };

/** `order` (far to near) with each drawing moved to just after the object it sits on. */
export function placeDecals(order: readonly number[], items: readonly DecalItem[]): number[] {
  const key = (id: number, copy?: number) => `${id}:${copy ?? 0}`, hostAt = new Map<string, number>();
  for (const i of order) if (!hostAt.has(key(items[i].id, items[i].copy))) hostAt.set(key(items[i].id, items[i].copy), i);
  const hostOf = (i: number): number | undefined => {
    const on = items[i].on;
    if (on === undefined || on === items[i].id) return undefined;
    const h = hostAt.get(key(on, items[i].copy)) ?? hostAt.get(key(on));
    return h !== undefined && items[h].on === undefined ? h : undefined;
  };
  const decals = order.filter((i) => hostOf(i) !== undefined);
  return order.filter((i) => hostOf(i) === undefined).flatMap((i) => [i, ...decals.filter((d) => hostOf(d) === i)]);
}

/** The way into the object from the plane a shape is drawn on. */
export const facingOf = (s: { plane: { n: V3 }; out?: boolean }): V3 => (s.out ? [-s.plane.n[0], -s.plane.n[1], -s.plane.n[2]] : s.plane.n);

/**
 * Whether a drawing's face is turned away from the viewer. `facing`: the way into the object (facingOf). Only
 * while its object is there (`hosts`): with the object gone, nothing hides it, so it stays visible and can be picked.
 */
export const decalAway = (it: DecalItem, toward: V3, hosts: ReadonlySet<number>): boolean =>
  it.on !== undefined && hosts.has(it.on) && !!it.facing && dot(it.facing, toward) >= 0;
