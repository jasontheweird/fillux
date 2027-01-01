import polygonClipping from "polygon-clipping";
import { dot, sub, type Face, type Mesh, type Plane, type V3 } from "../src/model/geom";
import { meshOf, type MeshShape, type ProfileShape, type Shape } from "./model";
import { csg } from "./csg";
import { isFlatSet, solidify } from "./booleans";
import { boolean, regions as curveRegions, uniteAll } from "./path-ops";
import { pathInPlane, shapeFromPath } from "./path-shape";
import { flatten, type ShapePath } from "./bezier";

/**
 * Illustrator's Shape Builder (Shift+M) for flat shapes on one plane. The selected outlines cut each other into
 * regions; dragging across regions merges them into one shape, a click splits one region out, Alt erases. Every
 * original shape loses what was merged or erased and keeps the rest, as in Illustrator.
 */
/** `path`: the region as a Bézier shape (curves kept); `poly`: its outline flattened, for drawing and picking. */
export type Region = { poly: polygonClipping.Polygon; owners: number[]; path: ShapePath };
export type Builder = { kind: "2d"; plane: Plane; shapes: ProfileShape[]; polys: polygonClipping.Polygon[]; paths: ShapePath[]; regions: Region[] };

const MAX_SHAPES = 8;   // 2^8 - 1 overlap combinations; more would be slow and is never needed on one figure

export function builderRegions(shapes: Shape[]): Builder | string {
  const ps = shapes.filter((s): s is ProfileShape => s.kind === "profile");
  if (!ps.length) return "Select the flat shapes first (V), then Shift+M.";
  if (ps.length !== shapes.length) return "Shape Builder works on drawn shapes only, not on merged solids.";
  if (ps.length > MAX_SHAPES) return `Shape Builder takes up to ${MAX_SHAPES} shapes at once.`;
  const base = ps[0], pl = base.plane;
  for (const s of ps.slice(1)) {
    if (Math.abs(Math.abs(dot(s.plane.n, pl.n)) - 1) > 1e-6 || Math.abs(dot(sub(s.plane.o, pl.o), pl.n)) > 0.5)
      return "These shapes are not on one plane. Move them onto the same plane first.";
  }
  // regions on Bézier paths (path-ops.ts): merged pieces keep their curves
  const paths = ps.map((s) => pathInPlane(s, pl));
  const flat = (p: ShapePath) => [flatten(p.outer), ...p.holes.map((h) => flatten(h))] as polygonClipping.Polygon;
  const polys = paths.map(flat);
  const regions: Region[] = curveRegions(paths).flatMap((r) =>
    r.shapes.map((path) => ({ path, poly: flat(path), owners: ps.filter((_, i) => r.mask & (1 << i)).map((s) => s.id) })));
  return { kind: "2d", plane: pl, shapes: ps, polys, paths, regions };
}

/** Merge the picked regions into one shape (or erase them); every original shape keeps what is left of it. */
export function builderApply(b: Builder, picked: number[], mode: "merge" | "erase", nextId: () => number): { removed: number[]; added: ProfileShape[] } {
  const chosen = [...new Set(picked)].filter((i) => i >= 0 && i < b.regions.length).map((i) => b.regions[i]);
  if (!chosen.length) return { removed: [], added: [] };
  const cut = uniteAll(chosen.map((g) => g.path));
  const touched = new Set(chosen.flatMap((g) => g.owners));
  const added: ProfileShape[] = [];
  // the merged shape takes the look (thickness, colour, dashed) of the backmost shape it came from
  if (mode === "merge") { const from = b.shapes.find((s) => touched.has(s.id))!; for (const p of cut) added.push(shapeFromPath(p, b.plane, from, nextId())); }
  b.shapes.forEach((s, i) => {
    if (!touched.has(s.id)) return;
    for (const p of boolean("minus", [b.paths[i], ...cut])) added.push(shapeFromPath(p, b.plane, s, nextId()));
  });
  return { removed: [...touched], added };
}

/* ---------- 3D: the selected solids cut into volume cells ---------- */
export type Cell = { mesh: Mesh; owners: number[] };
export type Builder3 = { kind: "3d"; shapes: Shape[]; meshes: Mesh[]; cells: Cell[] };

const MAX_SOLIDS = 6;   // every overlap combination is a chain of solid booleans; more gets slow

/**
 * 2D when the shapes are profiles on one plane with one thickness (the result stays editable: radius, thickness);
 * 3D otherwise; flat shapes then become solids, so merging a flat shape into a solid gives a solid.
 */
export function makeBuilder(shapes: Shape[]): Builder | Builder3 | string {
  if (!shapes.length) return "Select the shapes first (V), then Shift+M.";
  if (isFlatSet(shapes)) return builderRegions(shapes);
  // a flat shape among solids becomes a solid first, as tall as they are (see solidify)
  const solid = solidify(shapes);
  return typeof solid === "string" ? solid : builderCells(solid);
}

export function builderCells(shapes: Shape[]): Builder3 | string {
  if (shapes.length > MAX_SOLIDS) return `The 3D Shape Builder takes up to ${MAX_SOLIDS} solids at once.`;
  const meshes = shapes.map(meshOf), boxes = meshes.map(bbox), cells: Cell[] = [];
  for (let mask = 1; mask < 1 << shapes.length; mask++) {
    const ins = [...shapes.keys()].filter((i) => mask & (1 << i)), outs = [...shapes.keys()].filter((i) => !(mask & (1 << i)));
    if (ins.some((i) => ins.some((j) => !overlaps(boxes[i], boxes[j])))) continue;          // these solids do not all meet
    let m: Mesh = meshes[ins[0]];
    for (const i of ins.slice(1)) { m = csg("intersect", m, meshes[i]); if (!m.faces.length) break; }
    if (!m.faces.length) continue;
    for (const i of outs) if (overlaps(bbox(m), boxes[i])) { m = csg("subtract", m, meshes[i]); if (!m.faces.length) break; }
    if (!m.faces.length || volumeOf(m) < 1e-3) continue;
    const owners = ins.map((i) => shapes[i].id);
    for (const piece of pieces(m)) cells.push({ mesh: piece, owners });
  }
  return { kind: "3d", shapes, meshes, cells };
}

/** Merge the picked cells into one solid (or erase them); every original solid keeps what is left of it. */
export function builderApply3d(b: Builder3, picked: number[], mode: "merge" | "erase", nextId: () => number): { removed: number[]; added: MeshShape[] } {
  const chosen = [...new Set(picked)].filter((i) => i >= 0 && i < b.cells.length).map((i) => b.cells[i]);
  if (!chosen.length) return { removed: [], added: [] };
  let cut = chosen[0].mesh;
  for (const c of chosen.slice(1)) cut = csg("union", cut, c.mesh);
  const touched = new Set(chosen.flatMap((c) => c.owners)), added: MeshShape[] = [];
  const make = (mesh: Mesh, from: Shape): MeshShape => ({ id: nextId(), kind: "mesh", mesh, offset: [0, 0, 0], ghost: from.ghost });
  if (mode === "merge") added.push(make(cut, b.shapes.find((s) => touched.has(s.id))!));
  b.shapes.forEach((s, i) => {
    if (!touched.has(s.id)) return;
    const rest = csg("subtract", b.meshes[i], cut);
    if (rest.faces.length && volumeOf(rest) > 1e-3) for (const piece of pieces(rest)) added.push(make(piece, s));
  });
  return { removed: [...touched], added };
}

type Box = { lo: V3; hi: V3 };
const EPS = 1e-4;
function bbox(m: Mesh): Box {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const f of m.faces) for (const p of f.outer) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  return { lo, hi };
}
/** Boxes that share volume (touching faces do not count). */
const overlaps = (a: Box, b: Box) => [0, 1, 2].every((k) => a.lo[k] < b.hi[k] - EPS && b.lo[k] < a.hi[k] - EPS);
const touches = (a: Box, b: Box) => [0, 1, 2].every((k) => a.lo[k] <= b.hi[k] + EPS && b.lo[k] <= a.hi[k] + EPS);

/** Volume of a closed mesh, by the divergence theorem (fan triangles of each face). */
function volumeOf(m: Mesh): number {
  let v = 0;
  for (const f of m.faces) for (const r of [f.outer]) for (let i = 1; i < r.length - 1; i++) {
    const a = r[0], b = r[i], c = r[i + 1];
    v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return Math.abs(v) / 6;
}

/**
 * The separate pieces of a mesh (a bar through a box leaves two ends). Faces sharing a corner point join; pieces whose
 * bounding boxes still touch are joined too, which covers faces the boolean split at a point on a neighbour's edge.
 */
function pieces(m: Mesh): Mesh[] {
  const n = m.faces.length, parent = [...Array(n).keys()];
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (a: number, b: number) => { parent[find(a)] = find(b); };
  const key = (p: V3) => p.map((x) => Math.round(x * 1000)).join(",");
  const at = new Map<string, number>();
  m.faces.forEach((f, i) => { for (const p of f.outer) { const k = key(p), j = at.get(k); if (j === undefined) at.set(k, i); else join(i, j); } });
  let groups = groupBy(n, find, m.faces);
  for (let changed = true; changed && groups.length > 1;) {
    changed = false;
    const bx = groups.map((g) => bbox({ faces: g, corners: [] }));
    outer: for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) if (touches(bx[i], bx[j])) {
      groups = [...groups.filter((_, k) => k !== i && k !== j), [...groups[i], ...groups[j]]]; changed = true; break outer;
    }
  }
  return groups.map((faces) => ({ faces, corners: m.corners.filter(([a]) => faces.some((f) => f.outer.some((p) => key(p) === key(a)))) }));
}
function groupBy(n: number, find: (i: number) => number, faces: Face[]): Face[][] {
  const g = new Map<number, Face[]>();
  for (let i = 0; i < n; i++) { const r = find(i); g.set(r, [...(g.get(r) ?? []), faces[i]]); }
  return [...g.values()];
}
