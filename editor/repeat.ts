import { add, meshPoints, sub, type Face, type Mesh, type V3 } from "../src/model/geom";

/**
 * Repeat: a shape drawn
 * `count` times, evenly spaced, and still one shape you can edit. Change the original and every copy follows; ↑ / ↓
 * change the count; the handles or the Repeat box set the spacing; Expand turns it into separate shapes.
 * - "x" / "y": a row along that floor axis, `gap` between neighbours;
 * - "z": a stack upward, `gap` between them;
 * - "circle": around a vertical axis on the floor, `radius` from it to each copy's centre, each copy turned to face out.
 * Repeats combine, applied in order, each repeating everything the ones before it made (X then Y is a grid). A circle
 * together with an axis is a spiral along that axis: the axis's count and gap set its
 * length (or height, for Z) exactly as a row or a stack would; the circle's count is the copies to one turn, its radius
 * the spiral's. Circle + Z is a spiral staircase (library figure 09); circle + X or Y a coil lying along that axis.
 */
export type RepeatMode = "x" | "y" | "z" | "circle";
export type Repeat = { mode: RepeatMode; count: number; gap: number; radius: number };

export const MAX_COPIES = 200;
type Box = { min: V3; max: V3 };
type Axis = 0 | 1 | 2;
/** What the repeats come to once combined, each step naming the repeats (by index) it is made of. */
type Plan =
  | { kind: "row"; axis: Axis; count: number; gap: number; owner: number }
  | { kind: "ring"; count: number; radius: number; owner: number }
  | { kind: "coil"; axis: Axis; count: number; gap: number; perTurn: number; radius: number; along: number; round: number };

export function boxOf(m: Mesh): Box {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of meshPoints(m)) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], p[a]); max[a] = Math.max(max[a], p[a]); }
  return { min, max };
}
const centre = (b: Box): V3 => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
const AXIS = { x: 0, y: 1, z: 2 } as const;
const unit = (a: Axis): V3 => [a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0];

/** A shape's repeats, in order (older documents kept one `repeat`). */
export const stagesOf = (s: { repeats?: Repeat[]; repeat?: Repeat }): Repeat[] => s.repeats ?? (s.repeat ? [s.repeat] : []);
const clampCount = (n: number) => Math.max(1, Math.min(MAX_COPIES, Math.round(n)));

/** The repeats as steps: the circle and the first axis repeat after it (or before it) join into one spiral. */
export function planOf(stages: readonly Repeat[]): Plan[] {
  const ci = stages.findIndex((r) => r.mode === "circle"), ai = stages.findIndex((r) => r.mode !== "circle");
  return stages.flatMap((r, i): Plan[] => {
    if (ci >= 0 && ai >= 0 && (i === ci || i === ai)) {
      if (i !== Math.min(ci, ai)) return [];                                   // the pair is placed once, where it first appears
      const c = stages[ci], a = stages[ai];
      return [{ kind: "coil", axis: AXIS[a.mode as "x" | "y" | "z"], count: clampCount(a.count), gap: a.gap, perTurn: clampCount(c.count), radius: c.radius, along: ai, round: ci }];
    }
    return [r.mode === "circle" ? { kind: "ring", count: clampCount(r.count), radius: r.radius, owner: i } : { kind: "row", axis: AXIS[r.mode], count: clampCount(r.count), gap: r.gap, owner: i }];
  });
}
/** How many copies in all. */
export const copiesOf = (stages: readonly Repeat[]) => planOf(stages).reduce((n, p) => n * p.count, 1);
const owners = (p: Plan) => (p.kind === "coil" ? [p.along, p.round] : [p.owner]);

/** Where copy i of a step sits: a move (row, stack), a turn (ring), or a turn and a move along the turn's axis (coil). */
function placement(p: Plan, b: Box, i: number): (q: V3) => V3 {
  if (p.kind === "row") { const d = unit(p.axis), step = b.max[p.axis] - b.min[p.axis] + p.gap; return (q) => add(q, d, step * i); }
  if (p.kind === "ring") return turnAbout(2, ringAxis(p.radius, b), (2 * Math.PI * i) / p.count);
  const turn = turnAbout(p.axis, coilAxis(p.axis, p.radius, b), (2 * Math.PI * i) / p.perTurn), d = unit(p.axis), step = b.max[p.axis] - b.min[p.axis] + p.gap;
  return (q) => add(turn(q), d, step * i);
}
/** A turn by t about the line along axis a through c. */
function turnAbout(a: Axis, c: V3, t: number): (q: V3) => V3 {
  const [i, j] = ([0, 1, 2] as Axis[]).filter((k) => k !== a), cos = Math.cos(t), sin = Math.sin(t);
  return (q) => { const out: V3 = [q[0], q[1], q[2]], di = q[i] - c[i], dj = q[j] - c[j]; out[i] = c[i] + di * cos - dj * sin; out[j] = c[j] + di * sin + dj * cos; return out; };
}
/** A circle's axis: `radius` back from the original's centre along −X, so the original sits at angle 0. */
const ringAxis = (radius: number, b: Box): V3 => { const c = centre(b); return [c[0] - radius, c[1], b.min[2]]; };
/** A coil's axis: up the Z axis as a ring's; along X or Y it runs `radius` above the original, which starts at the bottom of the turn. */
const coilAxis = (a: Axis, radius: number, b: Box): V3 => { const c = centre(b); return a === 2 ? [c[0] - radius, c[1], c[2]] : [c[0], c[1], c[2] + radius]; };

/** The mesh with the repeats applied: all of them, or only the steps made of repeats before `upTo`. */
export function withStages(m: Mesh, stages: readonly Repeat[], upTo = stages.length): Mesh {
  return planOf(stages).filter((p) => owners(p).every((o) => o < upTo)).reduce((acc, p) => (p.count > 1 ? repeatStep(acc, p) : acc), m);
}
function repeatStep(m: Mesh, p: Plan): Mesh {
  const b = boxOf(m), faces: Face[] = [], corners: Array<[V3, V3]> = [], wires: Array<[V3, V3]> = [];
  for (let i = 0; i < p.count; i++) {
    const at = placement(p, b, i), o = at([0, 0, 0]), turn = (n: V3): V3 => sub(at(n), o);   // normals turn but do not move
    for (const f of m.faces) faces.push({ ...f, outer: f.outer.map(at), holes: f.holes.map((h) => h.map(at)), n: turn(f.n) });
    for (const [q, r] of m.corners) corners.push([at(q), at(r)]);
    for (const [q, r] of m.wires ?? []) wires.push([at(q), at(r)]);
  }
  return { faces, corners, ...(wires.length ? { wires } : {}) };
}

/** For Expand: each step in turn, with the mesh it repeats and where its copy i goes. */
export function expandSteps(m: Mesh, stages: readonly Repeat[]): Array<{ count: number; at: (i: number) => (q: V3) => V3 }> {
  let sofar = m;
  return planOf(stages).filter((p) => p.count > 1).map((p) => {
    const b = boxOf(sofar), step = { count: p.count, at: (i: number) => placement(p, b, i) };
    sofar = repeatStep(sofar, p);
    return step;
  });
}

/** A fresh repeat in this mode for a shape of this size: 3 copies, a gap of half its size (whole grid steps), or a
 * circle wide enough that neighbours do not touch. Joined with an axis into a spiral, a circle takes 8 to a turn. */
export function defaultRepeat(mode: RepeatMode, m: Mesh, grid: number, count = 3): Repeat {
  const b = boxOf(m), size = (a: number) => b.max[a] - b.min[a];
  const along = mode === "circle" ? Math.max(size(0), size(1)) : size(AXIS[mode]);
  const gap = Math.max(grid, Math.round((along * 0.5) / grid) * grid);
  const n = Math.max(count, 3), radius = Math.max(along, (along * 1.4) / (2 * Math.sin(Math.PI / n)));
  return { mode, count, gap, radius: Math.round(radius / grid) * grid || grid };
}

/**
 * The spacing handles, one per repeat (by its index): a point to drag and the world direction dragging along it
 * changes that repeat's spacing (a row's or stack's gap at its last copy; a circle's or spiral's radius beside the
 * original). Each is placed on what the steps before it made.
 */
export function repeatHandles(m: Mesh, stages: readonly Repeat[]): Array<{ stage: number; at: V3; dir: V3 }> {
  const out: Array<{ stage: number; at: V3; dir: V3 }> = [];
  let sofar = m;
  for (const p of planOf(stages)) {
    const b = boxOf(sofar), c = centre(b);
    if (p.kind === "row" && p.count > 1) out.push(rowHandle(p, b, c, p.owner));
    if (p.kind === "ring" && p.count > 1) { const o = ringAxis(p.radius, b); out.push({ stage: p.owner, at: [o[0] + p.radius + (b.max[0] - b.min[0]) / 2 + 6, c[1], c[2]], dir: [1, 0, 0] }); }
    if (p.kind === "coil") {
      if (p.count > 1) out.push(rowHandle(p, b, c, p.along));
      // the radius: straight out from the coil's axis through the original
      const o = coilAxis(p.axis, p.radius, b), dir: V3 = p.axis === 2 ? [1, 0, 0] : [0, 0, -1], a = p.axis === 2 ? 0 : 2;
      const at: V3 = [c[0], c[1], c[2]]; at[a] = o[a] + dir[a] * (p.radius + (b.max[a] - b.min[a]) / 2 + 6);
      out.push({ stage: p.round, at, dir });
    }
    sofar = p.count > 1 ? repeatStep(sofar, p) : sofar;
  }
  return out;
}
function rowHandle(p: Extract<Plan, { kind: "row" | "coil" }>, b: Box, c: V3, stage: number): { stage: number; at: V3; dir: V3 } {
  const at = placement(p, b, p.count - 1)(c);                                 // the last copy's far side
  at[p.axis] += (b.max[p.axis] - b.min[p.axis]) / 2 + 6;
  return { stage, at, dir: unit(p.axis) };
}

/** A repeat's spacing after its handle moved `t` along its direction: a gap is shared among the gaps. */
export function respace(r: Repeat, from: Repeat, t: number, grid: number, snap: boolean): Repeat {
  const k = (v: number) => (snap ? Math.round(v / grid) * grid : v);
  if (r.mode === "circle") return { ...r, radius: Math.max(grid, k(from.radius + t)) };
  return { ...r, gap: k(from.gap + t / Math.max(1, from.count - 1)) };
}
