import { sub, wiresBy, type V3 } from "../src/model/geom";
import { copiesOf, expandSteps, stagesOf } from "./repeat";
import { baked, baseMeshOf, type Shape } from "./model";

/**
 * Expand: a repeated shape as separate shapes, one per copy, each where its copy was (the first keeps the id). With
 * several repeats, each step (a spiral counts as one) is applied in turn to all the copies made so far, placed by the
 * box of everything made so far, exactly as the drawing does.
 */
export function expandRepeat(s: Shape, nextId: () => number): Shape[] {
  const stages = stagesOf(s), { repeat: _r, repeats: _rs, ...plain } = s;
  if (copiesOf(stages) <= 1) return [plain];
  let parts: Shape[] = [plain];
  for (const step of expandSteps(baseMeshOf(s), stages)) {
    parts = parts.flatMap((p) => Array.from({ length: step.count }, (_x, i) => (i === 0 ? p : moved(p, step.at(i)))));
  }
  // each piece keeps its place in the order, so motions given to the repeat still play one copy after another
  const n = parts.length, seq = (s.seq ?? 0) * n;
  return parts.map((p, i) => ({ ...p, id: i === 0 ? s.id : nextId(), ...(s.name && i > 0 ? { name: `${s.name} ${i + 1}` } : {}), ...(s.anims?.length ? { seq: seq + i } : {}) }));
}

/** A shape carried by a move or turn of space (its plane for an outline; its faces for a solid). */
function moved(s: Shape, at: (p: V3) => V3): Shape {
  const o = at([0, 0, 0]), turn = (v: V3): V3 => sub(at(v), o);
  if (s.kind === "profile") { const pl = s.plane; return { ...s, plane: { o: at(pl.o), u: turn(pl.u), v: turn(pl.v), n: turn(pl.n) } }; }
  const b = baked(s), off = b.offset, put = (p: V3): V3 => at([p[0] + off[0], p[1] + off[1], p[2] + off[2]]);
  return { ...b, offset: [0, 0, 0], axes: (b.axes ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]]).map((a) => turn(a as V3)) as [V3, V3, V3], mesh: {
    faces: b.mesh.faces.map((f) => ({ ...f, outer: f.outer.map(put), holes: f.holes.map((h) => h.map(put)), n: turn(f.n) })),
    corners: b.mesh.corners.map(([p, q]) => [put(p), put(q)] as [V3, V3]),
    ...wiresBy(b.mesh, put),
  } };
}
