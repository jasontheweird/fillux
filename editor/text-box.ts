import { inPolygon, add, scale, type Plane, type Profile, type V2 } from "../src/model/geom";
import type { Projector } from "../src/core/iso";
import { PX_PER_UNIT, planePoint, type ProfileShape, type Shape } from "./model";
import { outlinePlane } from "./taper";
import type { TextInfo } from "./text";

/**
 * A text's box, after Illustrator: a click types a point text, whose box hugs the words and whose
 * handles scale the type; a drag draws an area, whose handles resize the area and the words run on inside it. Box
 * measures are px before the text's own sideways `stretch`; x runs right and y down from the plane's origin.
 */
export type Axes = [number, number];
export type TextShape = ProfileShape & { text: TextInfo };
export const isText = (s: Shape | undefined | null): s is TextShape => !!s && s.kind === "profile" && !!s.text;
export type TextHandle = { h: [-1 | 0 | 1, -1 | 0 | 1]; at: V2 };

export const LINE = 1.2;
const SMALLEST = 0.02, FROM_PX = 0.01;
const axesOf = (t: TextInfo): Axes => t.axes ?? [1, 1];

/** A point of the text (px, y down) in its plane. */
export const onPlane = (t: TextInfo, [x, y]: V2): V2 => { const [a, b] = axesOf(t); return [(x * (t.stretch ?? 1) * a) / PX_PER_UNIT, (-y * b) / PX_PER_UNIT]; };
/** A step in the plane as px of the text as seen (its stretch included). */
export const seenPx = (t: TextInfo, d: V2): V2 => { const [a, b] = axesOf(t); return [d[0] * a * PX_PER_UNIT, -d[1] * b * PX_PER_UNIT]; };

/** Width and height of the box in px, as seen. */
export function sizeOf(s: TextShape): { w: number; h: number } {
  const t = s.text, st = t.stretch ?? 1;
  if (t.area) return { w: t.area.w * st, h: Math.max(t.area.h, t.box?.h ?? 0) };
  if (t.box) return { w: t.box.w * st, h: t.box.h };
  const pts = (s.glyphs ?? []).flatMap((g) => g.outer.map((q) => seenPx(t, q)));     // a text kept before boxes were
  return { w: Math.max(0, ...pts.map((p) => p[0])), h: Math.max(t.size * LINE * t.content.split("\n").length, ...pts.map((p) => p[1])) };
}
/** The box's corners on screen, clockwise from the top left as read. */
export function boxOnScreen(s: TextShape, P: Projector): V2[] {
  const { w, h } = sizeOf(s), st = s.text.stretch ?? 1, pl = outlinePlane(s);
  return ([[0, 0], [w, 0], [w, h], [0, h]] as V2[]).map(([x, y]) => P(...planePoint(pl, onPlane(s.text, [x / st, y]))).slice(0, 2) as V2);
}
export function textHandles(s: TextShape, P: Projector): TextHandle[] {
  const [a, b, c, d] = boxOnScreen(s, P), mid = (p: V2, q: V2): V2 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  return [{ h: [-1, -1], at: a }, { h: [0, -1], at: mid(a, b) }, { h: [1, -1], at: b }, { h: [1, 0], at: mid(b, c) }, { h: [1, 1], at: c }, { h: [0, 1], at: mid(c, d) }, { h: [-1, 1], at: d }, { h: [-1, 0], at: mid(d, a) }];
}

const scaled = (gs: readonly Profile[], x: number, y: number): Profile[] => {
  const at = (q: V2): V2 => [q[0] * x, q[1] * y];
  return gs.map((g) => ({ outer: g.outer.map(at), holes: g.holes.map((r) => r.map(at)) }));
};
/** The text's plane with the box's top left moved by px as seen. */
const shifted = (s: TextShape, dx: number, dy: number): Plane => {
  const [u, v] = onPlane({ ...s.text, stretch: 1 }, [dx, dy]);
  return { ...s.plane, o: add(add(s.plane.o, scale(s.plane.u, u)), scale(s.plane.v, v)) };
};
/**
 * The text as it was (`from`) with a handle dragged by `d` px. Shift (`keep`) keeps the proportions, Alt (`centre`)
 * works from the middle. A point text is scaled: up and down is its type size, sideways more than that its stretch. An
 * area only changes size: the words are laid out in it again by the caller; with Cmd (`whole`) the area and the type in
 * it scale together, in proportion, its lines as they are.
 */
export function dragHandle(from: TextShape, h: TextHandle["h"], d: V2, keep: boolean, centre: boolean, whole = false): TextShape {
  const { w, h: high } = sizeOf(from), t = from.text, k = centre ? 2 : 1;
  const grow = (size: number, way: number, by: number) => Math.max(SMALLEST, 1 + (way * by * k) / Math.max(size, FROM_PX));
  let fx = h[0] ? grow(w, h[0], d[0]) : 1, fy = h[1] ? grow(high, h[1], d[1]) : 1;
  if (keep || whole) fx = fy = h[0] && h[1] ? (fx * w * w + fy * high * high) / (w * w + high * high) : h[0] ? fx : fy;   // a corner: the drag along its diagonal
  const still = (way: number) => (centre || !way ? 0.5 : way < 0 ? 1 : 0);      // which point of the box stays: middle, far side, near side
  const plane = shifted(from, (w - w * fx) * still(h[0]), (high - high * fy) * still(h[1]));
  if (t.area && !whole) return { ...from, plane, text: { ...t, area: { w: t.area.w * fx, h: high * fy } } };
  const glyphs = scaled(from.glyphs ?? [], fx, fy);
  return { ...from, plane, glyphs, profile: glyphs[0] ?? from.profile,
    text: { ...t, size: t.size * fy, stretch: ((t.stretch ?? 1) * fx) / fy, ...(t.box ? { box: { w: t.box.w * fy, h: t.box.h * fy } } : {}), ...(t.area ? { area: { w: t.area.w * fy, h: t.area.h * fy } } : {}) } };
}

/** Where the typing mark stands (px of the text, top and foot): after the last letter of the last line. */
export function caretOf(s: TextShape): [V2, V2] {
  const t = s.text, line = t.size * LINE, st = t.stretch ?? 1;
  const typed = t.content.endsWith("\n") || !t.content ? 0 : (t.content.match(/ +$/)?.[0].length ?? 0) * t.size * 0.28;
  const lines = Math.max(1, Math.round((t.box?.h ?? line) / line)), top = (lines - 1) * line;
  let x = 0;
  if (!t.content.endsWith("\n")) for (const g of s.glyphs ?? []) {
    const px = g.outer.map((q) => seenPx(t, q)), y = px.reduce((m, q) => m + q[1], 0) / px.length;
    if (y >= top - line * 0.1) x = Math.max(x, ...px.map((q) => q[0] / st));
  }
  x += typed + (x > 0 ? t.size * 0.04 : 0);
  return [[x, top + t.size * 0.12], [x, top + t.size * 1.12]];
}
/** Is a screen point in the text's box? */
export const inBox = (s: TextShape, P: Projector, p: V2): boolean => inPolygon(boxOnScreen(s, P), p);
