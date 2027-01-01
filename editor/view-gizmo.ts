import { Cam, proj } from "../src/core/iso";
import { inPolygon, type V3 } from "../src/model/geom";

/**
 * The view cube: a small cube in the top-left corner,
 * drawn with the camera as it is. Drag it to turn the view (sideways: around the vertical; up and down: look more or
 * less from above); click a face to look straight at it; double-click for Iso again. It has its own little
 * canvas, so it never takes a click from drawing, selecting or the hand (H / Space).
 */
export type Facing = { az: number; k: number };
export type GizmoHost = {
  facing: () => Facing;                 // where the camera looks from now
  turn: (f: Facing) => void;            // while dragging (the editor snaps to a named view near it)
  face: (f: Facing) => void;            // a face clicked
  home: () => void;                     // double-click
};

const SIZE = 84, R = 21, DRAG_PX = 3, DEG_PER_PX = 0.6, K_PER_PX = 0.008;
// each face: its outward normal, its label, and the view that looks straight at it
const FACES: Array<{ n: V3; label: string; look: Facing }> = [
  { n: [0, 0, 1], label: "TOP", look: { az: 0, k: 1 } },
  { n: [0, 1, 0], label: "FRONT", look: { az: 0, k: 0 } },
  { n: [1, 0, 0], label: "SIDE", look: { az: 90, k: 0 } },
  { n: [0, -1, 0], label: "BACK", look: { az: 180, k: 0 } },
  { n: [-1, 0, 0], label: "LEFT", look: { az: 270, k: 0 } },
  { n: [0, 0, -1], label: "UNDER", look: { az: 0, k: 1 } },
];

export function viewGizmo(host: GizmoHost): { render: () => void } {
  const svg = document.getElementById("gizmo") as unknown as SVGSVGElement;
  let drag: { x: number; y: number; from: Facing; moved: boolean } | null = null;
  let hits: Array<{ ring: Array<[number, number]>; look: Facing }> = [];

  const render = () => {
    const f = host.facing(), C = Cam(f.az, f.k, 1); C.ox = SIZE / 2; C.oy = SIZE / 2;
    const P = proj(C), zf = Math.sqrt(Math.max(0, 1 - f.k * f.k));
    const toward: V3 = zf < 1e-9 ? [0, 0, 1] : [Math.sin((f.az * Math.PI) / 180), Math.cos((f.az * Math.PI) / 180), f.k / zf];
    const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    // a face's corners: the centre of the face out along its normal, then the two other axes either way
    const corners = (n: V3): V3[] => {
      const a = n.findIndex((x) => x !== 0), [i, j] = [0, 1, 2].filter((q) => q !== a);
      return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => { const c: V3 = [n[0] * R, n[1] * R, n[2] * R]; c[i] = p * R; c[j] = q * R; return c; });
    };
    const shade = (n: V3) => (n[2] !== 0 ? "n2" : n[0] !== 0 ? "n0" : "n1");
    const shown = FACES.filter((q) => dot(q.n, toward) > 1e-6);
    hits = shown.map((q) => ({ ring: corners(q.n).map((c) => P(...c) as [number, number]), look: q.look }));
    svg.innerHTML = shown.map((q, i) => {
      const ring = hits[i].ring, cx = ring.reduce((s, p) => s + p[0], 0) / 4, cy = ring.reduce((s, p) => s + p[1], 0) / 4;
      const big = dot(q.n, toward) > 0.35;                                      // only faces seen well enough get a label
      return `<path class="gz ${shade(q.n)}" d="M${ring.map((p) => p.map((x) => x.toFixed(1)).join(" ")).join("L")}Z"/>` +
        (big ? `<text x="${cx.toFixed(1)}" y="${(cy + 3).toFixed(1)}">${q.label}</text>` : "");
    }).join("");
  };

  const at = (e: PointerEvent): [number, number] => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  svg.addEventListener("pointerdown", (e) => { try { svg.setPointerCapture(e.pointerId); } catch { /* not a live pointer: the drag still works inside the cube */ } const [x, y] = at(e); drag = { x, y, from: host.facing(), moved: false }; });
  svg.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (e.buttons === 0) { drag = null; return; }                              // the release went missing
    const [x, y] = at(e), dx = x - drag.x, dy = y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_PX) return;
    drag.moved = true;
    host.turn(turned(drag.from, dx, dy));
  });
  svg.addEventListener("pointerup", (e) => {
    const d = drag; drag = null;
    if (!d || d.moved) return;
    const [x, y] = at(e), hit = hits.find((h) => inPolygon(h.ring, [x, y]));
    if (hit) host.face(hit.look);
  });
  svg.addEventListener("dblclick", () => host.home());
  return { render };
}

/** Where a drag of (dx, dy) pixels turns the view to (the cube and the hand's Shift-drag turn alike). */
export function turned(from: Facing, dx: number, dy: number): Facing {
  return { az: (((from.az - dx * DEG_PER_PX) % 360) + 360) % 360, k: Math.max(0, Math.min(1, from.k + dy * K_PER_PX)) };
}

