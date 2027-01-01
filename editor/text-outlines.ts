import { add, scale, type V2 } from "../src/model/geom";
import { flatten, type PathRing, type ShapePath } from "./bezier";
import { syncProfile, type Doc, type Group, type ProfileShape } from "./model";
import { nestRings, parsePathRings } from "./svg-import";
import type { Outline } from "./text";
import { LINE, onPlane, type TextShape } from "./text-box";

/**
 * Create Outlines: a text becomes shapes, one object per letter with its curves
 * kept, so V moves a letter and A edits its points. A letter of several pieces (i, ế) is a group: it moves as one.
 */
export const ringsOf = (o: Pick<Outline, "paths" | "dx" | "dy">): PathRing[] =>
  o.paths.flatMap(parsePathRings).map((r) => ({ closed: true, anchors: r.anchors.map((a) => ({ ...a, p: [a.p[0] + o.dx, a.p[1] + o.dy] as V2 })) }));
/** The letters of a text as a reader counts them (an accent belongs to its letter), without the spaces. */
export function lettersOf(content: string): string[] {
  const S = (Intl as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  return (S ? Array.from(new S(undefined, { granularity: "grapheme" }).segment(content), (x) => x.segment) : [...content]).filter((c) => c.trim());
}
type Letter = { name: string; pieces: ShapePath[] };
const extent = (rs: readonly PathRing[]) => { const p = rs.flatMap((r) => flatten(r)), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };

/**
 * A text's outlines sorted into its letters. `alone`: each letter drawn by itself, which tells how many outlines it has
 * and how large it is. When that does not fit (letters joined into one sign, outlines in another order), pieces above
 * one another on a line make a letter.
 */
export function byLetter(rings: readonly PathRing[], content: string, size: number, alone: ReadonlyMap<string, readonly PathRing[]>): Letter[] {
  const letters = lettersOf(content), out: Letter[] = [];
  let i = 0, fits = true;
  for (const name of letters) {
    const own = alone.get(name) ?? [], mine = rings.slice(i, i + own.length);
    if (!own.length) continue;                                                  // a sign the font does not draw
    const a = extent(own), b = mine.length === own.length ? extent(mine) : null;
    if (!b || Math.abs(a.x1 - a.x0 - b.x1 + b.x0) > size * 0.02 || Math.abs(a.y1 - a.y0 - b.y1 + b.y0) > size * 0.02) { fits = false; break; }
    out.push({ name, pieces: nestRings(mine) }); i += own.length;
  }
  return (fits && i === rings.length ? out : stacked(nestRings(rings), size)).filter((l) => l.pieces.length);
}
function stacked(pieces: ShapePath[], size: number): Letter[] {
  const items = pieces.map((p) => ({ p, e: extent([p.outer]) })).map((q) => ({ ...q, line: Math.floor((q.e.y0 + q.e.y1) / 2 / (size * LINE)) })).sort((a, b) => a.line - b.line || a.e.x0 - b.e.x0);
  const out: Array<{ pieces: ShapePath[]; line: number; x0: number; x1: number }> = [];
  for (const { p, e, line } of items) {
    const last = out[out.length - 1], shared = last && last.line === line ? Math.min(last.x1, e.x1) - Math.max(last.x0, e.x0) : 0;
    if (last && shared > 0.5 * Math.min(last.x1 - last.x0, e.x1 - e.x0)) { last.pieces.push(p); last.x0 = Math.min(last.x0, e.x0); last.x1 = Math.max(last.x1, e.x1); }
    else out.push({ pieces: [p], line, x0: e.x0, x1: e.x1 });
  }
  return out.map((l, i) => ({ name: `Letter ${i + 1}`, pieces: l.pieces }));
}

/** The document with a text replaced, where it was, by its letters; the ids of the new shapes. */
export function withLetters(doc: Doc, s: TextShape, letters: readonly Letter[]): { doc: Doc; ids: number[] } {
  const { text, glyphs: _g, name: _n, path: _p, taper: _t, cuts: _c, ...look } = s;
  let next = doc.nextId;
  const groups: Group[] = [], ids: number[] = [];
  const made = letters.flatMap(({ name, pieces }): ProfileShape[] => {
    const many = pieces.length > 1 ? next++ : undefined;
    if (many !== undefined) groups.push({ id: many, name, ...(s.group !== undefined ? { parent: s.group } : {}) });
    return pieces.map((piece) => {
      const id = next++, start = onPlane(text, piece.outer.anchors[0].p), way = (v: V2): V2 => onPlane(text, v);
      const ring = (r: PathRing): PathRing => ({ closed: true, anchors: r.anchors.map((a) => { const q = way(a.p); return { ...a, p: [q[0] - start[0], q[1] - start[1]] as V2, ...(a.in ? { in: way(a.in) } : {}), ...(a.out ? { out: way(a.out) } : {}) }; }) });
      ids.push(id);
      return syncProfile({ ...look, id, name, radius: 0, radii: undefined, ...(many !== undefined ? { group: many } : {}),
        plane: { ...s.plane, o: add(add(s.plane.o, scale(s.plane.u, start[0])), scale(s.plane.v, start[1])) }, path: { outer: ring(piece.outer), holes: piece.holes.map(ring) } });
    });
  });
  return { doc: { ...doc, nextId: next, shapes: doc.shapes.flatMap((q) => (q.id === s.id ? made : [q])), ...(groups.length ? { groups: [...(doc.groups ?? []), ...groups] } : {}) }, ids };
}
