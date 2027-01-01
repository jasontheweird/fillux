import { cleanFill } from "../src/scene/fill-paint";
import { cleanGradient } from "../src/scene/gradient";
import { cleanPattern } from "../src/scene/pattern";
import type { Doc, Shape } from "./model";

/**
 * A document's mistakes, in words (empty: fine). A document written by hand
 * is checked before it is drawn, so a slip shows as a sentence, not as a broken figure.
 */
const KINDS = new Set(["appear", "float", "spin", "draw", "move"]);
const isV3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x));
const isV2 = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number" && Number.isFinite(x));

const isAnchor = (a: unknown) => {
  const x = a as { p?: unknown; in?: unknown; out?: unknown; kind?: unknown };
  return !!x && isV2(x.p) && (x.in === undefined || isV2(x.in)) && (x.out === undefined || isV2(x.out)) && ["corner", "smooth", "symmetric"].includes(String(x.kind));
};
/** A Bézier path (bezier.ts): an outer ring and holes, each a list of anchors; closed rings need 3+ anchors, open 2+. */
function pathProblems(path: unknown, at: string): string[] {
  const p = path as { outer?: { anchors?: unknown[]; closed?: unknown }; holes?: unknown };
  const ring = (r: { anchors?: unknown[]; closed?: unknown } | undefined) => !!r && Array.isArray(r.anchors) && typeof r.closed === "boolean"
    && (r.anchors.length >= (r.closed ? 3 : 2) || (r.anchors.length === 2 && r.anchors.some((a) => !!(a as { in?: unknown; out?: unknown }).in || !!(a as { out?: unknown }).out))) && r.anchors.every(isAnchor);
  const out: string[] = [];
  if (!ring(p?.outer)) out.push(`${at}: path.outer needs anchors ({p, in?, out?, kind}) and closed`);
  if (!Array.isArray(p?.holes) || !(p.holes as Array<{ anchors?: unknown[]; closed?: unknown }>).every((h) => ring(h) && h.closed)) out.push(`${at}: path.holes must be a list of closed rings`);
  return out;
}

/** The gradient and pattern of something in a file, rebuilt from their checked values: nothing else the file holds goes on to be drawn. */
function cleanPaint<T extends { gradient?: unknown; pattern?: unknown }>(o: T): T {
  const { gradient: g, pattern: p, ...rest } = o, gradient = cleanGradient(g), pattern = cleanPattern(p);
  return { ...rest, ...(gradient ? { gradient } : {}), ...(pattern ? { pattern } : {}) } as T;
}
/** A checked document with only the checked values in its fills. */
export const cleanFills = (doc: Doc): Doc => ({ ...doc, shapes: doc.shapes.map((s) => { const c = cleanPaint(s); return Array.isArray(c.faceFills) ? { ...c, faceFills: c.faceFills.map(cleanPaint) } : c; }) });

export function checkDoc(doc: Doc): string[] {
  const out: string[] = [];
  if (!Array.isArray(doc.shapes) || !doc.shapes.length) return ["no shapes"];
  const ids = new Set<number>();
  const groupIds = new Set((doc.groups ?? []).map((g) => g.id));
  doc.shapes.forEach((s: Shape, i) => {
    const at = `shape ${i + 1} (id ${s.id})`;
    if (typeof s.id !== "number") out.push(`${at}: id must be a number`);
    if (ids.has(s.id) || groupIds.has(s.id)) out.push(`${at}: id ${s.id} used twice (shapes and groups share one count)`);
    ids.add(s.id);
    if (s.kind === "profile") {
      const pl = s.plane;
      if (!pl || ![pl.o, pl.u, pl.v, pl.n].every(isV3)) out.push(`${at}: plane needs o, u, v, n as [x, y, z]`);
      else {
        const len = (v: number[]) => Math.hypot(v[0], v[1], v[2]), dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        if ([pl.u, pl.v, pl.n].some((v) => Math.abs(len(v) - 1) > 1e-3)) out.push(`${at}: plane u, v, n must be unit vectors`);
        if (Math.abs(dot(pl.u, pl.v)) > 1e-3 || Math.abs(dot(pl.u, pl.n)) > 1e-3 || Math.abs(dot(pl.v, pl.n)) > 1e-3) out.push(`${at}: plane u, v, n must be square to each other`);
      }
      if (s.on !== undefined && !Number.isInteger(s.on)) out.push(`${at}: on must be the id of the shape it is drawn on`);
      if (s.out !== undefined && typeof s.out !== "boolean") out.push(`${at}: out must be true or false`);
      if (s.gradient !== undefined && !cleanGradient(s.gradient))
        out.push(`${at}: gradient must be { angle, stops: [{ at: 0..1, color: #RRGGBB }, …] } with two or more stops`);
      else if (s.gradient?.grain !== undefined && !(typeof s.gradient.grain === "number" && s.gradient.grain > 0)) out.push(`${at}: gradient grain must be a number above 0`);
      if (s.pattern !== undefined && !cleanPattern(s.pattern))
        out.push(`${at}: pattern must be { kind: dots | stripes | squiggle, color: #RRGGBB, size: above 0, angle }`);
      if (s.faceFills !== undefined && (!Array.isArray(s.faceFills) || !s.faceFills.every((f: { n: unknown; fill: unknown; gradient?: unknown; pattern?: unknown }) => (f?.pattern === undefined || !!cleanPattern(f.pattern)) && isV3(f?.n) && cleanFill(f.fill, "") === String(f.fill).toUpperCase() && (f.gradient === undefined || !!cleanGradient(f.gradient)))))
        out.push(`${at}: faceFills must be a list of { n: [x, y, z], fill: a #RRGGBB colour, gradient?, pattern? }`);
      if (!s.profile || !Array.isArray(s.profile.outer) || s.profile.outer.length < 3 || !s.profile.outer.every(isV2)) out.push(`${at}: profile.outer needs 3 or more [u, v] points`);
      if (!Array.isArray(s.profile?.holes)) out.push(`${at}: profile.holes must be a list (may be empty)`);
      if (typeof s.thickness !== "number" || s.thickness < 0) out.push(`${at}: thickness must be 0 or more`);
      if (typeof s.radius !== "number" || s.radius < 0) out.push(`${at}: radius must be 0 or more`);
      const t = s.text as { content?: unknown; font?: unknown; size?: unknown } | undefined;
      if (t !== undefined && !(typeof t?.content === "string" && typeof t.font === "string" && Number(t.size) > 0)) out.push(`${at}: text must have content, font and a size in px`);
      const im = s.image as { id?: unknown; w?: unknown; h?: unknown } | undefined;
      if (im !== undefined && !(typeof im?.id === "string" && /^[\w-]+$/.test(im.id) && Number(im.w) > 0 && Number(im.h) > 0)) out.push(`${at}: image must have an id and its w and h in px`);
      if (s.cuts !== undefined && !(Array.isArray(s.cuts) && s.cuts.every((c: { on?: unknown; a?: unknown; b?: unknown; open?: unknown }) => typeof c?.on === "string" && isV2(c.a) && isV2(c.b) && (c.open === undefined || Number.isFinite(c.open)))))
        out.push(`${at}: cuts must be a list of { on: a part's name, a: [x, y], b: [x, y] }`);
      if (s.taper !== undefined && !(s.taper && Object.entries(s.taper).every(([l, k]) => (l === "top" || l === "bottom") && typeof k === "number" && k >= 0 && k <= 1)))
        out.push(`${at}: taper must be { top?: 0..1, bottom?: 0..1 }`);
      if (s.path !== undefined) out.push(...pathProblems(s.path, at));
      if (s.stroke !== undefined) {
        if (typeof s.stroke.width !== "number" || !(s.stroke.width > 0)) out.push(`${at}: stroke.width must be above 0`);
        if (cleanFill(s.stroke.fill, "") !== String(s.stroke.fill).toUpperCase()) out.push(`${at}: stroke.fill must be a #RRGGBB colour`);
      }
      if (s.path && !s.path.outer?.closed && !s.stroke) out.push(`${at}: an open path needs a stroke`);
    } else if (s.kind === "mesh") {
      if (s.stroke !== undefined && (!(s.stroke.width > 0) || cleanFill(s.stroke.fill, "") !== String(s.stroke.fill).toUpperCase())) out.push(`${at}: stroke needs a width above 0 and a #RRGGBB fill`);
      if (!isV3(s.offset)) out.push(`${at}: offset must be [x, y, z]`);
      if (!s.mesh || !Array.isArray(s.mesh.faces)) out.push(`${at}: mesh.faces must be a list`);
      if (s.mesh && !s.mesh.faces.length && !s.mesh.wires?.length) out.push(`${at}: a mesh needs faces, or wires for a line`);
    } else out.push(`${at}: kind must be "profile" or "mesh"`);
    for (const a of s.anims ?? []) {
      if (!KINDS.has(a.kind)) out.push(`${at}: animation kind "${a.kind}" is not one of ${[...KINDS].join(", ")}`);
      if (!(a.duration > 0)) out.push(`${at}: ${a.kind} needs a duration in ms`);
      if (a.kind === "move" && !(a.path && isV3(a.path.from) && isV3(a.path.to))) out.push(`${at}: move needs path.from and path.to as [x, y, z] offsets`);
    }
    if (s.group !== undefined && !groupIds.has(s.group)) out.push(`${at}: group ${s.group} is not in groups`);
    if (s.paint && !["color", "gradient"].includes((s.paint as { kind: string }).kind)) out.push(`${at}: paint kind must be color or gradient`);
  });
  for (const g of doc.groups ?? []) if (typeof g.id !== "number") out.push(`group ${g.id}: id must be a number`);
  for (const g of doc.groups ?? []) if (g.parent !== undefined && !groupIds.has(g.parent)) out.push(`group ${g.id}: parent ${g.parent} is not a group`);
  for (const g of doc.groups ?? []) if (g.clip !== undefined && !Number.isInteger(g.clip)) out.push(`group ${g.id}: clip must be the id of the shape that masks it`);
  if (doc.motion && !["loop", "once"].includes(doc.motion.play)) out.push(`motion.play must be "loop" or "once"`);
  return out;
}
