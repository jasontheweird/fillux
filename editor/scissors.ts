import { toSegment, dot, type Mesh, type V2, type V3 } from "../src/model/geom";
import type { Projector } from "../src/core/iso";
import { chartOf, cutMesh, hiddenPoint, partAt, withoutCut, type Chart, type Cut } from "./cuts";
import { baseMeshOf, cutSource, cuttable, type Doc, type FaceFill, type ProfileShape, type Shape } from "./model";

/**
 * The Scissors (C; ): a side of a solid is one face until it is cut. A click on a side cuts it straight
 * across there (catching on a rounded corner's middle); a drag cuts any face along the line drawn, carried on to the
 * face's edges. Alt + click on a cut joins its two parts again. Each part keeps the colour the face had.
 */
export type ScissorsHost = {
  doc: () => Doc; setDoc: (d: Doc) => void; snapshot: () => void; render: () => void; say: (m: string) => void;
  cam: () => { P: Projector; toward: V3 }; select: (id: number) => void;
};
type Spot = NonNullable<ReturnType<typeof partAt>>;
const DRAG_PX = 5, CATCH_PX = 8, STRAIGHT = 0.12;

/** The line meant by a press at `a` and a release at `b` (null: a click): straight across or along when it nearly is. */
export function lineFor(c: Chart, a: Spot, b: V2 | null, caught?: number): Cut | null {
  if (!b) return a.wall ? { on: a.id, a: [caught ?? a.at[0], 0], b: [caught ?? a.at[0], 1] } : null;
  const dx = a.wall ? ((b[0] - a.at[0] + 1.5) % 1) - 0.5 : b[0] - a.at[0], dy = b[1] - a.at[1];
  // compared in real lengths: round the outline and up the side, or across the lid's two ways
  const w = Math.abs(dx) * (a.wall ? c.lengths[a.ring] : c.size[0]), h = Math.abs(dy) * (a.wall ? c.thickness : c.size[1]);
  const x = a.at[0] + dx / 2, y = (a.at[1] + b[1]) / 2;
  if (w < h * STRAIGHT) return { on: a.id, a: [x, 0], b: [x, 1] };
  if (h < w * STRAIGHT) return { on: a.id, a: [a.at[0], y], b: [a.at[0] + dx, y] };
  return { on: a.id, a: a.at, b: [a.at[0] + dx, b[1]] };
}

const plain = (s: ProfileShape): Mesh => baseMeshOf({ ...s, cuts: undefined });
const cutOut = (id: string) => id.includes("/");

/** The shape with the cut made, its colours handed on to both parts; null when the line does not divide the face. */
export function withCut(s: ProfileShape, cut: Cut): ProfileShape | null {
  const cuts = [...(s.cuts ?? []), cut], next: ProfileShape = { ...s, cuts };
  if (!chartOf(cutSource(next)).seams[cuts.length - 1].length) return null;
  if (!s.faceFills?.length) return next;
  const before = cutMesh(cutSource(s), plain(s)), faces = (id: (p: string) => boolean) => before.faces.filter((f) => id(f.part!));
  const same = (f: FaceFill, n: V3) => dot(f.n, n) > 0.99 * Math.hypot(...f.n) * Math.hypot(...n);
  const faceFills = s.faceFills.flatMap((f): FaceFill[] => {
    const here = f.part ? f.part === cut.on : faces((p) => p === cut.on).some((q) => same(f, q.n));
    if (!here) return [f];
    const elsewhere = !f.part && faces((p) => p !== cut.on).some((q) => same(f, q.n));
    return [...(elsewhere ? [f] : []), { ...f, part: cut.on + "/a" }, { ...f, part: cut.on + "/b" }];
  });
  return { ...next, faceFills };
}
/** The shape with cut `i` joined again: the whole face takes the first part's colour. */
export function withoutCutAt(s: ProfileShape, i: number): ProfileShape {
  const on = s.cuts![i].on, cuts = withoutCut(s.cuts!, i), inside = (f: FaceFill) => !!f.part?.startsWith(on + "/");
  const n = cutMesh(cutSource({ ...s, cuts }), plain(s)).faces.find((f) => f.part === on)?.n, kept = s.faceFills?.find(inside);
  const fills = [...(s.faceFills ?? []).filter((f) => !inside(f)), ...(kept && n ? [{ ...kept, n, part: cutOut(on) ? on : undefined }] : [])].map(({ part, ...f }) => (part ? { ...f, part } : f));
  const { cuts: _c, faceFills: _f, ...rest } = s;
  return { ...rest, ...(cuts.length ? { cuts } : {}), ...(fills.length ? { faceFills: fills } : {}) };
}

export function scissorsTool(host: ScissorsHost) {
  let press: { s: ProfileShape; c: Chart; spot: Spot; at: V2; to: V2 | null } | null = null, ghost: { s: ProfileShape; cut: Cut } | null = null;

  const look = (s: Shape | null, p: V2): { s: ProfileShape; c: Chart; spot: Spot } | string => {
    if (!s) return "Scissors: click or drag on a face of a solid.";
    const flat = s.kind === "profile" && s.thickness <= 0.01;
    if (!cuttable(s)) return flat ? "Scissors cut the faces of a solid: give the shape some thickness first (Cmd + drag)." : "Scissors work on drawn solids, not on balls, text or merged solids.";
    const { P, toward } = host.cam(), c = chartOf(cutSource(s)), spot = partAt(c, P, toward, p);
    return spot ? { s, c, spot } : s.repeats?.length || s.repeat ? "Scissors: cut the first of the repeated copies, the others follow." : "Scissors: click or drag on a face of a solid.";
  };
  /** A rounded corner's middle near the pointer, so a cut lands right on the edge. */
  function caught(c: Chart, spot: Spot, p: V2): number | undefined {
    if (!spot.wall) return undefined;
    const { P } = host.cam(), bits = c.parts.find((q) => q.id === spot.id)!.bits;
    let best: { x: number; d: number } | null = null;
    for (const m of c.marks) if (m.ring === spot.ring) for (const b of bits) {
      const lo = Math.min(...b.ring.map((q) => q[0])), hi = Math.max(...b.ring.map((q) => q[0]));
      if (m.x < lo - 1e-6 || m.x > hi + 1e-6) continue;
      const q = P(...b.place([m.x, spot.at[1]])), d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < CATCH_PX && (!best || d < best.d)) best = { x: m.x, d };
    }
    return best?.x;
  }
  /** The cut line under the pointer, if any. */
  function cutNear(s: ProfileShape, c: Chart, p: V2): number {
    const { P } = host.cam();
    let best = -1, near = CATCH_PX;
    c.seams.forEach((seam, i) => seam.forEach(([a, b]) => { const d = toSegment(p, P(...a) as V2, P(...b) as V2); if (d < near) { near = d; best = i; } }));
    return s.cuts?.length ? best : -1;
  }
  /** A side that runs all the way round opens out of sight too, so one cut leaves two parts and no second line in view. */
  function opened(c: Chart, cut: Cut | null): Cut | null {
    const open = cut && hiddenPoint(c, cut.on, host.cam().toward);
    return cut && open !== undefined && open !== null ? { ...cut, open } : cut;
  }
  function plan(): Cut | null {
    if (!press) return null;
    return opened(press.c, lineFor(press.c, press.spot, press.to, press.to ? undefined : caught(press.c, press.spot, press.at)));
  }
  return {
    /** A press given up (Esc, another tool, the window left). */
    cancel() { press = null; ghost = null; },
    down(p: V2, hit: Shape | null, alt: boolean) {
      const l = look(hit, p);
      if (typeof l === "string") { host.say(l); return; }
      host.select(l.s.id);
      if (alt) {
        const i = cutNear(l.s, l.c, p);
        if (i < 0) { host.say("Option-click right on a cut to join its two parts."); host.render(); return; }
        host.snapshot();
        host.setDoc({ ...host.doc(), shapes: host.doc().shapes.map((q) => (q.id === l.s.id ? withoutCutAt(l.s, i) : q)) });
        ghost = null; host.say("Joined: one face again."); host.render(); return;
      }
      press = { ...l, at: p, to: null };
      host.render();
    },
    move(p: V2, hit: Shape | null, alt: boolean) {
      if (press) {
        if (Math.hypot(p[0] - press.at[0], p[1] - press.at[1]) < DRAG_PX) press.to = null;
        else { const { P, toward } = host.cam(), q = partAt(press.c, P, toward, p); if (q && q.id === press.spot.id) press.to = q.at; }   // off the face: the last place on it counts
        const cut = plan(); ghost = cut && { s: press.s, cut };
      } else {
        const l = look(hit, p), cut = typeof l === "string" || alt ? null : opened(l.c, lineFor(l.c, l.spot, null, caught(l.c, l.spot, p)));
        ghost = cut && typeof l !== "string" ? { s: l.s, cut } : null;
      }
      host.render();
    },
    up(): boolean {
      if (!press) return false;
      const cut = plan(), s = press.s;
      press = null; ghost = null;
      if (!cut) { host.say("This face is flat: drag a line across it to cut it."); host.render(); return true; }
      const next = withCut(s, cut);
      if (!next) { host.say("That line does not divide the face: draw it right across."); host.render(); return true; }
      host.snapshot();
      host.setDoc({ ...host.doc(), shapes: host.doc().shapes.map((q) => (q.id === s.id ? next : q)) });
      host.say("Cut in two. Cut again, or press V and click a part to colour it. Option-click the cut to join it.");
      host.render(); return true;
    },
    /** The line the cut will run along. */
    draw(el: (tag: "path", attrs: Record<string, string | number>) => Element) {
      if (!ghost) return;
      const { P } = host.cam(), next = chartOf(cutSource({ ...ghost.s, cuts: [...(ghost.s.cuts ?? []), ghost.cut] }));
      const bits = next.parts.filter((q) => q.id.startsWith(ghost!.cut.on + "/")).flatMap((q) => q.bits), seen = (m: [V3, V3]) => bits.some((b) => dot(b.n, host.cam().toward) > 1e-6 && b.ring.some((q) => { const w = b.place(q); return Math.hypot(w[0] - m[0][0], w[1] - m[0][1], w[2] - m[0][2]) < 1e-6; }));
      const d = next.seams[next.seams.length - 1].filter(seen).map(([a, b]) => `M${P(...a).slice(0, 2).join(" ")}L${P(...b).slice(0, 2).join(" ")}`).join("");
      if (d) el("path", { d, class: press ? "vec-live" : "vec-rubber" });
    },
  };
}
