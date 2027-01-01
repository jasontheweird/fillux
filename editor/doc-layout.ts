import { meshPoints, type Mesh, type V3 } from "../src/model/geom";
import { pointAlong, type MovePath } from "../src/scene/move-path";
import type { Anim } from "../src/scene/choreo";
import { partsOf } from "./exports";
import type { Doc } from "./model";

/**
 * Where a document's parts sit against each other, in words. Two warnings: a part that goes into
 * another (their boxes share more than TOUCH in every direction), at rest or anywhere along its move; and a part that
 * rests on nothing (above the floor, with nothing under it), which is fine for a floating part and a slip otherwise.
 * The copies of one repeat stacked with a gap between them (plates spaced on purpose) are not named.
 * The boxes are the parts' bounds, so a turned part may be named when it only comes close.
 */
const TOUCH = 0.5, MOVE_STEPS = 10;
type Box = { lo: V3; hi: V3 };

export function layoutNotes(doc: Doc): string[] {
  const parts = partsOf(doc).filter((p) => !p.ghost && p.mesh.faces.length);
  const boxes = parts.map((p) => boxOf(p.mesh));
  const out: string[] = [];
  const moves = parts.map((p) => movesOf(p.anims));
  for (let a = 0; a < parts.length; a++) for (let b = a + 1; b < parts.length; b++) {
    if (inside(boxes[a], boxes[b])) { out.push(`${parts[a].name} goes into ${parts[b].name} (at rest)`); continue; }
    // a moving part against a still one, along its whole path
    const [m, s] = moves[a].length && !moves[b].length ? [a, b] : moves[b].length && !moves[a].length ? [b, a] : [-1, -1];
    if (m < 0) continue;
    const hit = moves[m].find((d) => inside(shifted(boxes[m], d), boxes[s]));
    if (hit) out.push(`${parts[m].name} goes into ${parts[s].name} while it moves (offset ${hit.map((v) => Math.round(v)).join(", ")})`);
  }
  boxes.forEach((bx, i) => {
    if (bx.lo[2] <= TOUCH || parts[i].anims?.some((a) => a.kind === "float")) return;
    const under = (o: Box) => o.lo[0] < bx.hi[0] && bx.lo[0] < o.hi[0] && o.lo[1] < bx.hi[1] && bx.lo[1] < o.hi[1];
    const held = boxes.some((o, j) => j !== i && under(o) && (Math.abs(o.hi[2] - bx.lo[2]) <= TOUCH || (parts[j].layer === parts[i].layer && o.hi[2] < bx.lo[2])));
    if (!held) out.push(`${parts[i].name} rests on nothing (its bottom is at z ${Math.round(bx.lo[2] * 10) / 10})`);
  });
  return out;
}

/** The offsets a part passes through on its moves, one leg after another. */
function movesOf(anims: readonly Anim[] | undefined): V3[] {
  const out: V3[] = [];
  let from: V3 | null = null;
  for (const a of anims ?? []) {
    if (a.kind !== "move" || !a.path) continue;
    const path: MovePath = from ? { ...a.path, from } : a.path;
    for (let i = 0; i <= MOVE_STEPS; i++) out.push(pointAlong(path, i / MOVE_STEPS));
    from = path.to;
  }
  return out;
}

const inside = (a: Box, b: Box) => [0, 1, 2].every((k) => Math.min(a.hi[k], b.hi[k]) - Math.max(a.lo[k], b.lo[k]) > TOUCH);
const shifted = (b: Box, d: V3): Box => ({ lo: [b.lo[0] + d[0], b.lo[1] + d[1], b.lo[2] + d[2]], hi: [b.hi[0] + d[0], b.hi[1] + d[1], b.hi[2] + d[2]] });
function boxOf(m: Mesh): Box {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of meshPoints(m)) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  return { lo, hi };
}
