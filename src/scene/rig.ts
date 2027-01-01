import { meshPoints, type Mesh, type V3 } from "../model/geom";
import { legsOf, poseAt, type Motion, type Mover, type Pose } from "./choreo";
import { pointAlong } from "./move-path";
import type { Camera } from "../core/iso";
import { heightOf, lifted, sceneCamera, turnedAbout, type MeshItem, type MeshScene } from "./mesh-scene";

/**
 * A figure's moving parts and the groups they sit in. Every part and every group is a mover (choreo.ts). Where a part is at time t: its own pose (a
 * spin about its own pivot, a lift, a shift along its path), then the pose of each group round it, from the innermost
 * out, each turning about that group's own pivot. A part is shown only while it and every group round it are shown;
 * its lines are drawn to the least of their shares. Pure: the web runtime, the editor's timeline and the exports agree.
 */
export type Rig = {
  movers: Mover[];                                   // the parts, then the groups (a group's mover is at parts + its index)
  chains: number[][];                                // per part: the groups round it, innermost first
  pivots: Array<[number, number, number] | null>;    // per mover: the point its spin turns about (null: no spin)
  axes: Array<0 | 1 | 2 | V3>;                       // per mover: the axis it spins about (a world axis, or its own, in the world)
  members: number[][];                               // per mover: the parts it carries
  animated: boolean;
};

const box = (meshes: readonly Mesh[]) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const m of meshes) for (const p of meshPoints(m)) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  return { x0, y0, x1, y1 };
};
const middle = (meshes: readonly Mesh[]): [number, number] => { const b = box(meshes); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; };
/** Halfway up the meshes (where a spin about a level axis turns them). */
const midZ = (meshes: readonly Mesh[]) => { let lo = Infinity, hi = -Infinity; for (const m of meshes) for (const p of meshPoints(m)) { lo = Math.min(lo, p[2]); hi = Math.max(hi, p[2]); } return hi > lo ? (lo + hi) / 2 : 0; };
const AXIS = { x: 0, y: 1, z: 2 } as const;
/** A single part spins about the centre of its points (as before groups); a group or a "together" set about its box's. */
const centroid = (m: Mesh): [number, number] => { let x = 0, y = 0, n = 0; for (const p of meshPoints(m)) { x += p[0]; y += p[1]; n++; } return [x / (n || 1), y / (n || 1)]; };

export function rigOf(scene: MeshScene): Rig {
  const parts = scene.meshes, groups = scene.groups ?? [];
  const chains = parts.map((m) => {
    const chain: number[] = [];
    for (let g = m.group; g !== undefined && !chain.includes(g); g = groups[g]?.parent) chain.push(g);
    return chain;
  });
  const members = [...parts.map((_, i) => [i]), ...groups.map((_, g) => parts.flatMap((_, i) => (chains[i].includes(g) ? [i] : [])))];
  const meshesOf = (k: number) => members[k].map((i) => parts[i]);
  const movers: Mover[] = [
    ...parts.map((m) => ({ anims: m.anims, copy: m.copy, copies: m.copies, height: heightOf(m) })),
    ...groups.map((g, k) => ({ anims: g.anims, copy: g.copy, copies: g.copies, height: Math.max(0, ...meshesOf(parts.length + k).map(heightOf)) })),
  ];
  // a spin's pivot: the mover's own middle, a point, or, for every mover spinning "together", the middle of them all
  const spinOf = (k: number) => movers[k].anims?.find((a) => a.kind === "spin");
  const together = movers.flatMap((_, k) => (spinOf(k)?.around === "group" ? meshesOf(k) : []));
  const shared = together.length ? middle(together) : null;
  const pivots = movers.map((_, k): [number, number, number] | null => {
    const a = spinOf(k);
    if (!a) return null;
    const xy = Array.isArray(a.around) ? a.around : a.around === "group" ? shared! : k < parts.length ? centroid(parts[k]) : middle(meshesOf(k));
    return [xy[0], xy[1], midZ(a.around === "group" ? together : meshesOf(k))];
  });
  // a spin about its own axis (dir) reads it in the part's own frame (a group's frame is the world's)
  const axes = movers.map((_, k): 0 | 1 | 2 | V3 => {
    const a = spinOf(k), d = a?.dir;
    if (!d) return AXIS[a?.axis ?? "z"];
    const f = k < parts.length ? parts[k].frame : undefined, w: V3 = f ? [0, 1, 2].map((i) => f[0][i] * d[0] + f[1][i] * d[1] + f[2][i] * d[2]) as V3 : [d[0], d[1], d[2]];
    const l = Math.hypot(...w);
    return l > 1e-9 ? [w[0] / l, w[1] / l, w[2] / l] : 2;
  });
  return { movers, chains, pivots, axes, members, animated: movers.some((m) => (m.anims ?? []).length > 0) };
}

const moved = (m: MeshItem, p: Pose, pivot: [number, number, number] | null, axis: 0 | 1 | 2 | V3) => lifted(turnedAbout(m, p.turn, pivot, axis), p.dz, p.shift);

/** Every part where it is at time t (empty when hidden), and how much of its lines are drawn. */
export function posedAt(scene: MeshScene, rig: Rig, motion: Motion, t: number): { meshes: MeshItem[]; draw: number[] } {
  const poses = poseAt(rig.movers, motion, t), n = scene.meshes.length, draw: number[] = [];
  const meshes = scene.meshes.map((m, i) => {
    let out = moved(m, poses[i], rig.pivots[i], rig.axes[i]), shown = poses[i].shown, share = poses[i].draw;
    for (const g of rig.chains[i]) { const p = poses[n + g]; out = moved(out, p, rig.pivots[n + g], rig.axes[n + g]); shown = shown && p.shown; share = Math.min(share, p.draw); }
    draw.push(share);
    return shown ? out : { ...m, faces: [], corners: [], wires: [] };
  });
  return { meshes, draw };
}

/**
 * The extra places a camera must hold so nothing it should see leaves the view: every place a spinning mover's parts
 * swing through when it turns about a point away from them, and the whole path of a trip that comes back (a trip that
 * does not is framed only where it is drawn, so it can fly in and out of the view).
 */
export function reachOf(scene: MeshScene, rig: Rig): MeshItem[] {
  const SWING_STEPS = 12, TRAVEL_STEPS = 8;                  // samples round a turn (a slanted turn peaks between quarters), along a path
  // a move that does not come back flies out of the frame the rest of the figure sets; when every part flies so,
  // nothing is left to set it, and the frame holds the whole way instead (else a lone ball fills the view)
  const flies = (k: number) => { const legs = legsOf(rig.movers[k]); return legs.length > 0 && !legs[0].a.back; };
  const allFly = scene.meshes.length > 0 && scene.meshes.every((_, i) => rig.members.some((m, k) => m.includes(i) && flies(k)));
  return rig.movers.flatMap((mv, k) => {
    const parts = rig.members[k].map((i) => scene.meshes[i]), pv = rig.pivots[k], legs = legsOf(mv);
    const swing = pv ? parts.flatMap((m) => Array.from({ length: SWING_STEPS - 1 }, (_, q) => turnedAbout(m, (2 * Math.PI * (q + 1)) / SWING_STEPS, pv, rig.axes[k]))) : [];
    const travel = legs[0]?.a.back || (allFly && legs.length) ? legs.flatMap((g) => parts.flatMap((m) => Array.from({ length: TRAVEL_STEPS + 1 }, (_, q) => lifted(m, 0, pointAlong(g.path, q / TRAVEL_STEPS))))) : [];
    return [...swing, ...travel];
  });
}

/** The hover lift a figure's frame leaves room for, as a share of its height (the editor preview's middle intensity). */
export const DEFAULT_LIFT = 0.19;
/**
 * The figure's camera on the stage: its own view when one was set (the editor's camera frame), else framed to hold the
 * parts, every place they swing or travel through (reachOf), and the hover lift above the tallest.
 */
export function frameOf(scene: MeshScene, rig: Rig = rigOf(scene), lift = DEFAULT_LIFT): Camera {
  if (scene.view) return sceneCamera(scene);
  const tall = Math.max(1, ...scene.meshes.flatMap((m) => meshPoints(m).map((p) => p[2])));
  return sceneCamera({ ...scene, meshes: [...scene.meshes, ...reachOf(scene, rig)] }, lift * tall);
}
