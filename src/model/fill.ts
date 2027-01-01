import polygonClipping, { type MultiPolygon, type Pair, type Polygon } from "polygon-clipping";
import { towardViewer, type Camera, type Projector } from "../core/iso";
import { dot, type Face, type Mesh, type V3 } from "./geom";
import { shadowColour, tones, type Tone } from "../scene/fill-paint";
import { gradientDef, toneGradient, type Gradient } from "../scene/gradient";
import type { Pattern } from "../scene/pattern";
import { grainOn, sprayLayers } from "../scene/spray";
import { pieceInk, type PatternUse } from "./pattern-ink";

/**
 * Filled drawing for solids and flat shapes. Two depth modes, one per object:
 *  - "iso3": every face toward the viewer is filled flat in one of three tones of its part's colour, chosen by the
 *    face's normal (top lightest, light from the upper left);
 *  - "front25": the front view filled flat, and behind it a joined sweep down-right in the part's side tone
 *    in its side-wall shade.
 * An optional offset copy is one union of the whole object, moved down-right, black on light grounds.
 * Seams between faces close by stroking each face in its own colour.
 */
export type DepthMode = "iso3" | "front25";
/** `front`: the face turned to the viewer is the front, in the token (toneFromFront). */
export type Look = { depth: DepthMode; sweepPct: number; shadow: boolean; shadowPct: number; darkGround: boolean; front?: boolean };
export const DEFAULT_LOOK: Look = { depth: "iso3", sweepPct: 8, shadow: false, shadowPct: 6, darkGround: false };
const PCT_MAX = 15; // an offset never above 15 % of the object

/** `line`: an open path drawn as a real stroke of this width in px, no fill (Figma gets a stroked vector).
 * `outline`: a closed flat shape's own stroke around its fill (the Fill box's Stroke swatch). */
export type FillFace = { d: string; tone: Tone; fill: string; line?: number; outline?: { color: string; width: number }; gradient?: Gradient; gradientBox?: [number, number, number, number];
  /** marks over the fill (pattern.ts), under the outline; `capped`: drawn larger than asked, there were too many */
  pattern?: { marks: Array<{ d: string; color: string }>; capped?: boolean };
  /** a spray gradient: what it covers and how wide its grains are, px (spray.ts makes the grains when it is drawn) */
  spray?: { region: MultiPolygon; size: number; capped?: boolean };
  /** a picture over the face: its pixels (a data URL; none: they are missing here) and the matrix of its unit square on screen */
  image?: { id: string; href?: string; m: readonly number[] } };
/** Parts far to near; a clip group (editor/clips.ts) holds the parts that show only inside its masks; with `lid` the mask is
 * a solid, drawn under them, and they show inside that lid (a path) only. */
export type ClipNode = { part: number } | { group: number; name: string; masks: number[]; kids: ClipNode[]; lid?: string };
export type FillPart = { index: number; sweep: { d: string; fill: string } | null; faces: FillFace[] };
export type FillDrawing = { shadow: { d: string; fill: string } | null; parts: FillPart[]; box: [number, number, number, number] | null };

const TOP = 0.45;     // a normal this far up is a lid
const SIDEWAYS = 1e-3;
const r2 = (n: number) => Math.round(n * 100) / 100;

const ringPath = (r: readonly Pair[]) => (r.length ? "M" + r.map((p) => r2(p[0]) + " " + r2(p[1])).join("L") + "Z" : "");
export const multiPath = (m: MultiPolygon) => m.map((poly) => poly.map(ringPath).join("")).join("");

/** Which tone a face takes: lids are the token, the side turned to the left half-shade, the right side the shade pair. */
export function toneOf(P: Projector, n: V3, lidOk = true): Tone {
  if (n[2] > TOP && lidOk) return "top";
  if (n[2] < -TOP) return "bottom";
  const o = P(0, 0, 0), q = P(n[0], n[1], n[2]), sx = q[0] - o[0];
  // a face turned straight at the viewer (the middle strip of a rounded corner) goes with the left side, so no third
  // side tone shows up as a stripe; flat "front" faces only exist in "front25"
  return sx > SIDEWAYS ? "right" : "left";
}

/**
 * Seen straight on (Look.front): the face turned to the viewer (within 45°) takes the token; every
 * other face is darker by default, up/left the half-shade, right/down the shade pair (light from the upper left).
 */
const FACING = Math.SQRT1_2;
export function toneFromFront(P: Projector, C: Camera, n: V3): Tone {
  if (dot(n, towardViewer(C)) > FACING) return "front";
  const o = P(0, 0, 0), q = P(n[0], n[1], n[2]), sx = q[0] - o[0], sy = q[1] - o[1];   // screen y grows downward
  return sx + sy > SIDEWAYS ? "right" : "left";
}

/**
 * A round side's one tone, from the mean direction of its seen part: never the lid's token (a lying cylinder's wall
 * turned up would otherwise melt into its lid); the right side's shade when it turns clearly right, else the half-shade.
 */
const ROUND_RIGHT = 0.05;
function roundTone(P: Projector, n: V3): Tone {
  const o = P(0, 0, 0), q = P(n[0], n[1], n[2]), sx = q[0] - o[0], len = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
  return sx / len > ROUND_RIGHT ? "right" : "left";
}

type Raw = { i: number; poly: Polygon; tone: Tone; key: string; depth: number; own?: FaceColour };
/** A side's own colour: the piece named `part` on a cut solid, else the one that has a facet facing `n`; its own gradient or pattern, when it has one, is used as it is. */
export type FaceColour = { n: V3; part?: string; fill: string; gradient?: Gradient; pattern?: Pattern };
const SAME_FACE = 0.99;   // cos: the same face direction

/**
 * Each facet's tone and the piece it belongs to: what is seen as one shape of one tone (a lid, a flat side, all of a
 * rounded one). A piece is picked, coloured and outlined as a whole. A rounded side is never split by the light: it is one piece until it is cut with the Scissors (editor/cuts.ts).
 */
function piecesOf(P: Projector, C: Camera, mesh: Mesh, front: boolean): Array<{ tone: Tone; key: string }> {
  const view = towardViewer(C);
  // seen from the front, one smooth surface (the facets of a rounded corner or a round side) is one face: one tone, one
  // colour
  // in iso, a side that turns (a cylinder's wall, a rounded box's) is one face too, in the tone of its seen part
  const surf = smoothSurfaces(mesh, view), lid = lidFaces(mesh, surf);
  return mesh.faces.map((f, i) => {
    const tone: Tone = front ? toneFromFront(P, C, surf[i].n) : surf[i].roundSide ? roundTone(P, surf[i].n) : toneOf(P, f.n, lid(f.n));
    return { tone, key: front || surf[i].roundSide ? `${surf[i].id}` : `${surf[i].id}|${tone}` };
  });
}
/** The piece of every facet (face-pick.ts, the Fill box): facets with one key are one piece. */
export const pieceKeys = (P: Projector, C: Camera, mesh: Mesh, front = false): string[] => piecesOf(P, C, mesh, front).map((p) => p.key);

function frontFaces(P: Projector, C: Camera, mesh: Mesh, front = false, own: readonly FaceColour[] = []): Raw[] {
  const view = towardViewer(C), pieces = piecesOf(P, C, mesh, front);
  const cosTo = (o: FaceColour, n: V3) => dot(o.n, n) / (Math.hypot(...o.n) * Math.hypot(...n) || 1);
  const holds = own.map((o) => new Set(mesh.faces.flatMap((f, i) => ((o.part ? f.part === o.part : cosTo(o, f.n) > SAME_FACE) ? [pieces[i].key] : []))));
  // two colours on one piece (given in views that split it differently): each facet takes the one it faces most
  const ownOf = (i: number) => own.reduce<FaceColour | undefined>((best, o, k) => (holds[k].has(pieces[i].key) && (!best || (!!o.part && !best.part) || (!!o.part === !!best.part && cosTo(o, mesh.faces[i].n) > cosTo(best, mesh.faces[i].n))) ? o : best), undefined);
  return mesh.faces.flatMap((f, i) => {
    if (dot(f.n, view) <= 1e-6) return [];
    const c = f.outer.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / f.outer.length) as V3;
    const poly: Polygon = [f.outer.map((p) => P(...p) as Pair), ...f.holes.map((h) => h.map((p) => P(...p) as Pair))];
    const mine = own.length ? ownOf(i) : undefined;
    return [{ i, poly, tone: pieces[i].tone, key: pieces[i].key, depth: dot(c, view), ...(mine ? { own: mine } : {}) }];
  }).sort((a, b) => a.depth - b.depth); // far to near inside a part (booleaned meshes are not convex)
}

/**
 * Which upward faces may be lids (the token): only the most upward direction of the mesh, and only when that direction
 * is one face's.
 * Lower upward faces and such a tie take the side tones, so the slopes read as sides.
 */
function lidFaces(mesh: Mesh, surf: ReadonlyArray<{ roundSide: boolean }>): (n: V3) => boolean {
  const ups = mesh.faces.filter((f, i) => !surf[i].roundSide && f.n[2] / (Math.hypot(...f.n) || 1) > TOP).map((f) => f.n.map((x) => x / (Math.hypot(...f.n) || 1)) as V3);
  if (!ups.length) return () => true;
  const top = Math.max(...ups.map((n) => n[2])), best = ups.filter((n) => n[2] > top - 1e-3);
  const one = best.every((n) => dot(n, best[0]) > SAME_FACE);
  return (n) => one && n[2] / (Math.hypot(...n) || 1) > top - 1e-3;
}

/** Faces meeting at less than this along a shared edge are one smooth surface (a rounded corner turns 15° a step). */
const SMOOTH = Math.cos((40 * Math.PI) / 180);
const vkey = (p: V3) => p.map((v) => Math.round(v * 1000)).join(",");
const area3 = (r: readonly V3[]) => {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; x += a[1] * b[2] - a[2] * b[1]; y += a[2] * b[0] - a[0] * b[2]; z += a[0] * b[1] - a[1] * b[0]; }
  return Math.hypot(x, y, z) / 2;
};
/**
 * Each face's smooth surface: faces sharing an edge at a small angle (not a marked corner) join one surface. A surface
 * is toned by its seen part's mean direction, and its own colour is any of its faces' normals that was coloured.
 */
const LID_POINTS = 8;                                                         // a face with more corners is the end of something round
const TURNS = Math.cos((2 * Math.PI) / 180);                                  // faces this close in direction are one flat side
export function smoothSurfaces(mesh: Mesh, view: V3): Array<{ id: number; n: V3; fills: V3[]; roundSide: boolean }> {
  const F = mesh.faces, up = F.map((_, i) => i);
  const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
  // (mesh.corners are line-drawing corners, E5: not used here, the angle decides; a zero-width facet left where two
  // rounded corners meet joins its neighbours, so it never splits a surface)
  const areas = F.map((f) => area3(f.outer)), tiny = 1e-6 * Math.max(1, ...areas);
  // the rim of a round lid is an edge however gently the wall leans away from it (a low cone, a wide taper)
  const lid = F.map((f) => f.outer.length > LID_POINTS);
  const edges = new Map<string, number>();
  F.forEach((f, i) => f.outer.forEach((a, k) => {
    const b = f.outer[(k + 1) % f.outer.length], key = vkey(a) + "|" + vkey(b);
    if (key.split("|")[0] === key.split("|")[1]) return;
    const j = edges.get(vkey(b) + "|" + vkey(a)) ?? edges.get(key);
    const smooth = j !== undefined && F[i].part === F[j].part && lid[i] === lid[j] && (areas[i] < tiny || areas[j] < tiny || dot(F[j].n, f.n) > SMOOTH * Math.hypot(...F[j].n) * Math.hypot(...f.n));
    if (smooth) up[root(i)] = root(j!);
    edges.set(key, i);
  }));
  const sum = new Map<number, V3>(), members = new Map<number, V3[]>();
  F.forEach((f, i) => {
    const r = root(i);
    members.set(r, [...(members.get(r) ?? []), f.n]);
    if (dot(f.n, view) <= 1e-6) return;
    const w = area3(f.outer), s = sum.get(r) ?? [0, 0, 0];
    sum.set(r, [s[0] + f.n[0] * w, s[1] + f.n[1] * w, s[2] + f.n[2] * w]);
  });
  // a round side: a surface that turns and whose every facet reaches its rim, as in the wall of any extruded, rounded or
  // tapered outline (a ball, or an edge rounded both ways, has facets with neighbours all round)
  const sharers = new Map<string, number[]>();
  const sides = (f: Face) => f.outer.flatMap((p, k) => { const a = vkey(p), b = vkey(f.outer[(k + 1) % f.outer.length]); return a === b ? [] : [a < b ? a + "|" + b : b + "|" + a]; });
  F.forEach((f, i) => { for (const e of sides(f)) sharers.set(e, [...(sharers.get(e) ?? []), i]); });
  const inner = new Set<number>();
  F.forEach((f, i) => { if (areas[i] >= tiny && sides(f).every((e) => sharers.get(e)!.some((j) => j !== i && root(j) === root(i)))) inner.add(root(i)); });
  const round = new Map<number, boolean>();
  for (const [r, ns] of members) round.set(r, !inner.has(r) && ns.some((n) => dot(n, ns[0]) < TURNS * Math.hypot(...n) * Math.hypot(...ns[0])));
  return F.map((f, i) => {
    const s = sum.get(root(i)), l = s ? Math.hypot(...s) : 0, roundSide = round.get(root(i)) ?? false;
    return { id: root(i), n: s && l > 1e-9 ? [s[0] / l, s[1] / l, s[2] / l] : f.n, fills: members.get(root(i)) ?? [f.n], roundSide };
  });
}

/** True when every face lies in one plane (a flat 2D shape: its two caps). */
export function isFlat(mesh: Mesh): boolean {
  const n0 = mesh.faces[0]?.n;
  return !!n0 && mesh.faces.every((f) => Math.abs(Math.abs(dot(f.n, n0)) - 1) < 1e-6);
}

/** True when every corner of the mesh lies behind (or on) every face's plane: its front faces never cover each other. */
export function isConvex(mesh: Mesh): boolean {
  const pts = mesh.faces.flatMap((f) => f.outer);
  return mesh.faces.every((f) => { const o = f.outer[0]; return pts.every((p) => dot(f.n, [p[0] - o[0], p[1] - o[1], p[2] - o[2]]) <= 1e-6); });
}

type Merged = { tone: Tone; key: string; own?: FaceColour; shape: MultiPolygon; facets: number[] };
/**
 * Faces of one tone become one shape, so the small strips of a rounded corner or a cylinder show no seams. A convex
 * part merges every face of a tone (its front faces never overlap); any other keeps far-to-near order and only merges
 * faces that follow each other in that order.
 */
function mergeTones(faces: Raw[], convex: boolean): Merged[] {
  const groups: Array<{ tone: Tone; key: string; own?: FaceColour; polys: Polygon[]; facets: number[] }> = [];
  const same = (g: { key: string; own?: FaceColour }, f: Raw) => g.key === f.key && g.own === f.own;   // a face's own colour is its own group
  for (const f of faces) {
    const g = convex ? groups.find((x) => same(x, f)) : groups.at(-1);
    if (g && same(g, f)) { g.polys.push(f.poly); g.facets.push(f.i); } else groups.push({ tone: f.tone, key: f.key, own: f.own, polys: [f.poly], facets: [f.i] });
  }
  return groups.map((g) => ({ tone: g.tone, key: g.key, own: g.own, shape: union(g.polys), facets: g.facets }));
}

const IN_PLANE = 0.99999;
const TOUCH = 0.01;   // two shapes meeting at an edge or a corner overlap by less than this part of the smaller one
function overlap(a: MultiPolygon, b: MultiPolygon): boolean {
  const p = boxOf(a), q = boxOf(b);
  if (!p || !q || p[2] <= q[0] || q[2] <= p[0] || p[3] <= q[1] || q[3] <= p[1]) return false;
  const area = (m: MultiPolygon) => m.reduce((t, [r]) => t + Math.abs(r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0)) / 2, 0);
  try { return area(polygonClipping.intersection(a, b)) > TOUCH * Math.min(area(a), area(b)); } catch { return true; }
}
/**
 * The facets each shape puts its marks on. A solid that was cut holds a flat side as many facets, painted at several
 * places in the order; its marks go on once, with the last of them, so no mark is split at a facet's edge. Not when
 * something painted in between covers the earlier facets: they then keep their own.
 */
function markFacets(mesh: Mesh, groups: readonly Merged[]): number[][] {
  // one side: one surface, or (a cut leaves neighbours that share no whole edge, so no surface) facets in one plane
  const planes = groups.map((g) => {
    const f = mesh.faces[g.facets[0]], l = Math.hypot(...f.n) || 1, n = f.n.map((v) => v / l) as V3;
    return g.facets.every((i) => dot(mesh.faces[i].n, n) > IN_PLANE * Math.hypot(...mesh.faces[i].n)) ? { n, d: dot(n, f.outer[0]) } : null;
  });
  const oneSide = (k: number, m: number) => {
    const a = planes[k], b = planes[m];
    return groups[k].tone === groups[m].tone && groups[k].own === groups[m].own && (groups[k].key === groups[m].key || (!!a && !!b && dot(a.n, b.n) > IN_PLANE && Math.abs(a.d - b.d) < 1e-3));
  };
  const out = groups.map((g) => g.facets), held = groups.map((g) => [g.shape]);
  groups.forEach((_g, k) => {
    const next = groups.findIndex((_h, m) => m > k && oneSide(k, m));
    if (next < 0 || groups.slice(k + 1, next).some((h) => held[k].some((s) => overlap(s, h.shape)))) return;
    out[next] = [...out[k], ...out[next]]; held[next] = [...held[k], ...held[next]]; out[k] = [];
  });
  return out;
}

function union(polys: Polygon[]): MultiPolygon {
  if (!polys.length) return [];
  try { return polygonClipping.union(polys[0], ...polys.slice(1)); }
  catch { return polys.map((p) => p); } // degenerate input: draw the pieces as they are
}

const moved = (m: MultiPolygon, dx: number, dy: number): MultiPolygon => m.map((poly) => poly.map((ring) => ring.map(([x, y]) => [x + dx, y + dy] as Pair)));

/** The area a shape sweeps when pushed along (dx, dy): the shape, its moved copy and the band each edge draws between. */
export function sweep(m: MultiPolygon, dx: number, dy: number): MultiPolygon {
  const bands: Polygon[] = [];
  for (const poly of m) for (const ring of poly) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    bands.push([[a, b, [b[0] + dx, b[1] + dy], [a[0] + dx, a[1] + dy]]]);
  }
  return union([...m, ...moved(m, dx, dy), ...bands]);
}

function boxOf(m: MultiPolygon): [number, number, number, number] | null {
  const pts = m.flat(2);
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const clampPct = (v: number) => Math.min(PCT_MAX, Math.max(0, Number.isFinite(v) ? v : 0));

/**
 * The whole object, filled. `order`: parts far to near (depth-order.ts); `fills`: each part's token colour.
 * Sizes in percent are of the object's larger side on screen, so they hold at any zoom.
 */
/** `gradients`: a part's gradient fill (gradient.ts), its stops shaded by each face's tone; a face's own colour wins. `patterns`: a part's pattern and where it is held (pattern-ink.ts), over its fill. */
export function drawFilled(P: Projector, C: Camera, meshes: readonly Mesh[], order: readonly number[], fills: readonly string[], look: Look, faceFills: readonly (readonly FaceColour[] | undefined)[] = [], gradients: readonly (Gradient | undefined)[] = [], patterns: readonly (PatternUse | undefined)[] = []): FillDrawing {
  // a flat shape (2D mode, thickness 0) is one face: always its token, whatever way it faces the camera
  const raw = meshes.map((m, i) => frontFaces(P, C, m, !!look.front, faceFills[i] ?? []).map((f) => (isFlat(m) ? { ...f, tone: "top" as Tone } : f)));
  const shapes = raw.map((faces) => union(faces.map((f) => f.poly)));
  const box = boxOf(shapes.flat());
  const size = box ? Math.max(box[2] - box[0], box[3] - box[1]) : 0;
  const diag = (pct: number) => (size * clampPct(pct)) / 100 / Math.SQRT2; // the same length down and right (45°)
  const flat = look.depth === "front25";
  const s = diag(look.sweepPct);
  const sprayOn = (region: MultiPolygon, grain: number): FillFace["spray"] => { const { size, capped } = grainOn(region, grain * C.S); return { region, size, ...(capped ? { capped } : {}) }; };
  /** The marks on one piece, repeat copy by repeat copy: each is held by its own frame. */
  const inkOn = (i: number, facets: readonly number[], tone: Tone, own?: FaceColour): FillFace["pattern"] => {
    const use = patterns[i], p = own ? own.pattern : use?.pattern, each = use?.frames.length ? meshes[i].faces.length / use.frames.length : 0;
    if (!use || !p || !each) return undefined;
    const got = use.frames.flatMap((f, k) => pieceInk(P, C, meshes[i].faces.slice(k * each, (k + 1) * each), facets.filter((q) => Math.floor(q / each) === k).map((q) => q - k * each), f, p) ?? []);
    const colours = [...new Set(got.flatMap((q) => q.marks.map((m) => m.color)))];
    return got.length ? { marks: colours.map((c) => ({ d: got.flatMap((q) => q.marks.filter((m) => m.color === c).map((m) => m.d)).join(""), color: own ? c : tones(c)[tone] })), ...(got.some((q) => q.capped) ? { capped: true } : {}) } : undefined;
  };
  const parts: FillPart[] = order.map((i) => {
    const t = tones(fills[i]);
    const sw = flat && s > 0 && shapes[i].length ? { d: multiPath(sweep(shapes[i], s, s)), fill: t.left } : null;
    const merged = mergeTones(raw[i].map((f) => ({ ...f, tone: flat ? "front" as Tone : f.tone })), isConvex(meshes[i])), marked = patterns[i] ? markFacets(meshes[i], merged) : [];
    const faces = merged.map((g, k) => {
        // a side's own gradient runs across that side as it was made; the object's runs across all of it, shaded by tone
        const gr = g.own ? g.own.gradient : gradients[i] ? toneGradient(gradients[i]!, g.tone) : undefined;
        const marks = inkOn(i, marked[k] ?? [], g.tone, g.own);
        const pb = !gr ? null : g.own ? boxOf(raw[i].flatMap((f) => (f.own === g.own && f.tone === g.tone ? [f.poly] : []))) : boxOf(shapes[i]);
        return { d: multiPath(g.shape), tone: g.tone, fill: gr ? gr.stops[0].color : g.own?.fill ?? t[g.tone], ...(gr ? { gradient: gr, ...(pb ? { gradientBox: pb } : {}) } : {}), ...(gr?.grain && pb ? { spray: sprayOn(g.shape, gr.grain) } : {}), ...(marks ? { pattern: marks } : {}) };
      });
    return { index: i, sweep: sw, faces };
  });
  let shadow: FillDrawing["shadow"] = null;
  if (look.shadow && box) {
    const whole = flat && s > 0 ? union(shapes.flatMap((m) => sweep(m, s, s))) : union(shapes.flat());
    const o = diag(look.shadowPct);
    if (o > 0) shadow = { d: multiPath(moved(whole, o, o)), fill: shadowColour(look.darkGround) };
  }
  return { shadow, parts, box };
}

/** SVG markup for the drawing (editor canvas and exports): one group per part, faces named by tone. */
export function filledMarkup(dr: FillDrawing, names: readonly string[] = [], ids: ReadonlyArray<number | undefined> = [], tree?: readonly ClipNode[]): string {
  const defs: string[] = [];
  let clips = 0;
  const path = (d: string, solid: string, id?: string, f?: Pick<FillFace, "line" | "outline" | "gradient" | "gradientBox" | "image" | "pattern" | "spray">) => {
    const at = id ? ` id="${id}"` : "";
    if (f?.image) {                                                           // the picture inside the face, then the face's own outline
      const { id: pic, href, m } = f.image, k = `image-${++clips}`, edge = f.outline ? ` stroke="${f.outline.color}" stroke-width="${r2(f.outline.width)}" stroke-linejoin="round"` : "";
      return `<g data-image="${pic}" data-m="${m.map(r2).join(" ")}"><clipPath id="${k}"><path d="${d}"/></clipPath><g clip-path="url(#${k})"><image href="${href ?? ""}" width="1" height="1" preserveAspectRatio="none" transform="matrix(${m.map(r2).join(" ")})"/></g><path${at} d="${d}" fill="none"${edge}/></g>`;
    }
    let fill = solid;
    const sprayed = f?.spray && f.gradient && f.gradientBox ? sprayLayers(f.gradient, f.gradientBox, f.spray.region, f.spray.size, true) : [];
    if (sprayed.length) fill = sprayed[0].color;
    else if (f?.gradient) { const gid = `fill-${defs.length + 1}`; defs.push(gradientDef(gid, f.gradient, f.gradientBox)); fill = `url(#${gid})`; }
    if (f?.line) return `<path${at} d="${d}" fill="none" stroke="${fill}" stroke-width="${r2(f.line)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    if (f && (f.pattern || sprayed.length)) {                                       // the fill, the marks or grains over it, then the outline over all
      const edge = f.outline ? `<path${id ? ` id="${id} outline"` : ""} d="${d}" fill="none" stroke="${f.outline.color}" stroke-width="${r2(f.outline.width)}" stroke-linejoin="round"/>` : "";
      const over = [...sprayed.slice(1).map((q, i) => ({ ...q, name: `spray ${i + 1}`, rule: "nonzero" })), ...(f.pattern?.marks ?? []).map((q, i) => ({ ...q, name: i ? `pattern ${i + 1}` : "pattern", rule: "evenodd" }))];
      // under a spray no stroke of its own: the ground's colour would show as a line all round it
      return `<path${at} d="${d}" fill="${fill}"${sprayed.length ? "" : ` stroke="${fill}" stroke-width="0.6" stroke-linejoin="round"`} fill-rule="evenodd"/>${over.map((q) => `<path${id ? ` id="${id} ${q.name}"` : ""} d="${q.d}" fill="${q.color}" fill-rule="${q.rule}"/>`).join("")}${edge}`;
    }
    const stroke = f?.outline ? `stroke="${f.outline.color}" stroke-width="${r2(f.outline.width)}"` : `stroke="${fill}" stroke-width="0.6"`;
    return `<path${at} d="${d}" fill="${fill}" ${stroke} stroke-linejoin="round" fill-rule="evenodd"/>`;
  };
  const out: string[] = [];
  if (dr.shadow) out.push(path(dr.shadow.d, dr.shadow.fill, "shadow"));
  const clean = (name: string) => name.replace(/[^A-Za-z0-9 _.×-]/g, "").trim() || "Shape", byIndex = new Map(dr.parts.map((p) => [p.index, p]));
  const one = (p: FillPart): string => {
    const id = clean(names[p.index] ?? `Shape ${p.index + 1}`);
    // Figma reads ids as layer names: "Box top", "Box side", … (one per face, so faces can be recoloured there)
    return `<g id="${id}"${ids[p.index] === undefined ? "" : ` data-shape="${ids[p.index]}"`}>` + (p.sweep ? path(p.sweep.d, p.sweep.fill, `${id} side`) : "") + p.faces.map((f, k) => path(f.d, f.fill, `${id} ${f.image ? "image" : f.line ? "stroke" : f.tone} ${k + 1}`, f)).join("") + `</g>`;
  };
  const node = (n: ClipNode): string => {
    if ("part" in n) { const p = byIndex.get(n.part); return p ? one(p) : ""; }
    const k = `clip-${++clips}`, inside = n.masks.flatMap((i) => byIndex.get(i)?.faces ?? []).map((f) => `<path d="${f.d}" clip-rule="evenodd"/>`).join("");
    const art = (name: string, inner: string) => `<g id="${name}" data-group="${n.group}" data-mask="${clean(names[n.masks[0]] ?? "Mask")}" clip-path="url(#${k})"><clipPath id="${k}">${inner}</clipPath>${n.kids.map(node).join("")}</g>`;
    if (n.lid === undefined) return art(clean(n.name), inside);
    // a solid mask: the solid, then the artwork on its lid
    return `<g id="${clean(n.name)}" data-group="${n.group}">${n.masks.map((part) => node({ part })).join("")}${n.kids.length && n.lid ? art("Artwork", `<path d="${n.lid}" clip-rule="evenodd"/>`) : ""}</g>`;
  };
  out.push(...(tree ? tree.map(node) : dr.parts.map(one)));
  return (defs.length ? `<defs>${defs.join("")}</defs>` : "") + out.join("");
}
