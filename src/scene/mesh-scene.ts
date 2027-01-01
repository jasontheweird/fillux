import { Cam, fitBox, proj, type Camera, type Vec3 } from "../core/iso";
import { drawMeshes } from "../model/hlr";
import { meshPoints, wiresBy, type Mesh, type V3 } from "../model/geom";
import type { Anim, Motion } from "./choreo";
import type { Paint } from "./paint";

/** A figure made in the shape builder: solids kept as faces, drawn by the hidden-line renderer. */
/** `stroke`: this solid's line weight as a multiple of the figure's (editor figures: 0.5); none = 1. `anims`: its
 * motions (choreo.ts), played as copy `copy` of `copies` of its shape. */
/** `frame`: the part's own directions (its width, height and face, unit, in the world), for a spin about its own axis. */
export type MeshItem = Mesh & { ghost?: boolean; stroke?: number; anims?: Anim[]; copy?: number; copies?: number; group?: number; frame?: [V3, V3, V3]; paint?: Paint };
/** A group of parts moved as one block (rig.ts): its motions, its place among groups animated together, the group it
 * sits in. A part's `group` is the innermost group round it (an index into the scene's groups). */
export type SceneGroup = { anims?: Anim[]; copy?: number; copies?: number; parent?: number };
/** `stack`: the meshes are in layer order and the upper of two coplanar ones hides the lower's lines (editor figures).
 * `ink`: the line colour on the dark plate (editor figures are grey; none: white).
 * `motion`: how its parts' motions play (loop or once, hover); none: still, hover only. */
export type MeshScene = { id: string; title: string; camera: { az: number; k: number }; meshes: MeshItem[]; groups?: SceneGroup[]; doc?: unknown; stack?: boolean; ink?: string; motion?: Motion; frame?: V3[]; view?: StageView };

/** A stage camera set by hand (the editor's camera frame): scale and offset in the 400 x 320 stage, the angle the scene's. */
export type StageView = { S: number; ox: number; oy: number };
/** The scene's camera: its own view when set, else framed to its parts (and room above for a lift of `reserve`). */
export const sceneCamera = (scene: MeshScene, reserve = 0): Camera => (scene.view ? { ...Cam(scene.camera.az, scene.camera.k, scene.view.S), ox: scene.view.ox, oy: scene.view.oy } : meshCamera(scene, [340, 262], reserve));

export const isMeshScene = (s: unknown): s is MeshScene => !!s && Array.isArray((s as MeshScene).meshes);

/**
 * Frames the figure in the 400 x 320 stage (340 x 262 inside), leaving room above for a lift of `reserve`. A scene with
 * its own `frame` (points to hold, as the editor's preview gives its canvas grid) is framed to those instead.
 */
export function meshCamera(scene: MeshScene, frame: [number, number] = [340, 262], reserve = 0): Camera {
  const C = Cam(scene.camera.az, scene.camera.k, 1);
  const pts: Vec3[] = scene.frame ? scene.frame.map((p) => p as Vec3) : [];
  if (!scene.frame) for (const m of scene.meshes) for (const p of meshPoints(m)) { pts.push(p as Vec3); if (reserve) pts.push([p[0], p[1], p[2] + reserve]); }
  if (pts.length) fitBox(C, pts, 200, 160, frame[0], frame[1]);
  return C;
}

export const lifted = (m: MeshItem, dz: number, shift: readonly [number, number, number] = [0, 0, 0]): MeshItem => {
  if (!dz && !shift[0] && !shift[1] && !shift[2]) return m;
  const up = (p: V3): V3 => [p[0] + shift[0], p[1] + shift[1], p[2] + shift[2] + dz];
  return { ...m, faces: m.faces.map((f) => ({ ...f, outer: f.outer.map(up), holes: f.holes.map((h) => h.map(up)) })), corners: m.corners.map(([a, b]) => [up(a), up(b)]), ...wiresBy(m, up) };
};

/** The middle of a mesh on the ground plan (x, y): the centre of its points. */
const middleOf = (m: Mesh): [number, number] => {
  let cx = 0, cy = 0, n = 0;
  for (const p of meshPoints(m)) { cx += p[0]; cy += p[1]; n++; }
  return [cx / (n || 1), cy / (n || 1)];
};
/**
 * Where each part's spin turns about (choreo's `around`): its own middle, a point given, or, for every part spinning
 * "group", the middle of the box round all of them (so they turn together like a turntable). Null: no spin.
 */
export function pivotsOf(meshes: readonly MeshItem[]): Array<[number, number] | null> {
  const spinOf = (m: MeshItem) => m.anims?.find((a) => a.kind === "spin");
  const together = meshes.filter((m) => spinOf(m)?.around === "group");
  let group: [number, number] | null = null;
  if (together.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const m of together) for (const p of meshPoints(m)) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    group = [(x0 + x1) / 2, (y0 + y1) / 2];
  }
  return meshes.map((m) => {
    const a = spinOf(m);
    if (!a) return null;
    if (Array.isArray(a.around)) return a.around;
    return a.around === "group" ? group : middleOf(m);
  });
}

/** The mesh turned by `angle` about the vertical line through `pivot` (its own middle when none): choreo's spin. */
export function turnedAbout(m: MeshItem, angle: number, pivot?: readonly number[] | null, axis: 0 | 1 | 2 | V3 = 2): MeshItem {
  if (!angle) return m;
  // about the vertical (Z) through (x, y), or about a level line along X or Y through (x, y, z): z defaults to the middle height
  const [cx, cy] = pivot ?? middleOf(m), cz = pivot?.[2] ?? midHeight(m);
  const c = Math.cos(angle), s = Math.sin(angle);
  // a world axis, or any unit direction (Rodrigues: v cos + (k × v) sin + k (k · v)(1 − cos))
  const dir = (v: V3): V3 => {
    if (axis === 0) return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
    if (axis === 1) return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
    if (axis === 2) return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
    const [kx, ky, kz] = axis, d = (kx * v[0] + ky * v[1] + kz * v[2]) * (1 - c);
    return [v[0] * c + (ky * v[2] - kz * v[1]) * s + kx * d, v[1] * c + (kz * v[0] - kx * v[2]) * s + ky * d, v[2] * c + (kx * v[1] - ky * v[0]) * s + kz * d];
  };
  const at = (p: V3): V3 => { const d = dir([p[0] - cx, p[1] - cy, p[2] - cz]); return [cx + d[0], cy + d[1], cz + d[2]]; };
  return { ...m, faces: m.faces.map((f) => ({ ...f, outer: f.outer.map(at), holes: f.holes.map((h) => h.map(at)), n: dir(f.n) })), corners: m.corners.map(([a, b]) => [at(a), at(b)]), ...wiresBy(m, at) };
}
const midHeight = (m: Mesh) => { let lo = Infinity, hi = -Infinity; for (const p of meshPoints(m)) { lo = Math.min(lo, p[2]); hi = Math.max(hi, p[2]); } return hi > lo ? (lo + hi) / 2 : 0; };
/** How tall a mesh stands (for motion amounts). */
export const heightOf = (m: Mesh) => { let lo = Infinity, hi = -Infinity; for (const p of meshPoints(m)) { lo = Math.min(lo, p[2]); hi = Math.max(hi, p[2]); } return hi > lo ? hi - lo : 0; };

/** The figure as a static SVG: white lines on black (or the light theme), each edge once. */
export function meshSceneSvg(scene: MeshScene, opts: { theme?: "dark" | "light"; stroke?: number } = {}): string {
  const dark = opts.theme !== "light", ink = dark ? scene.ink ?? "#ffffff" : "#111113", plate = dark ? "#000000" : "#ffffff";
  const C = meshCamera(scene), P = proj(C), drawn = drawMeshes(P, C, scene.meshes, undefined, { stack: scene.stack });
  const base = opts.stroke ?? 0.8;
  const body = scene.meshes.map((m, i) => `<path d="${drawn[i].lines}" fill="none"${m.ghost ? ' stroke-dasharray="6 5"' : ""}${m.stroke ? ` stroke-width="${+(base * m.stroke).toFixed(3)}"` : ""}/>`).join("\n");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 320" width="400" height="320" role="img" aria-label="${scene.title.replace(/"/g, "&quot;")}">`,
    `<rect width="400" height="320" fill="${plate}"/>`,
    `<g stroke="${ink}" stroke-width="${base}" stroke-linejoin="round" stroke-linecap="round">`, body, `</g></svg>`,
  ].join("\n");
}
