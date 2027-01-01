import { area, type Profile, type V2 } from "../src/model/geom";
import { flatten, type Anchor, type PathRing, type ShapePath } from "./bezier";

/**
 * SVG in: a simple vector file (an icon) dropped on the canvas becomes flat shapes. This part reads
 * the drawing: path data (every command, curves and arcs cut into short straight steps), the basic shapes, transforms,
 * and which closed outlines are holes in which (by how deep each sits inside the others, as the even-odd rule fills).
 * Outlines only stroked (fill none) draw nothing here. svg-drop.ts walks the file and places the result.
 */
export type Mat = [number, number, number, number, number, number];   // a b c d e f: x' = a x + c y + e, y' = b x + d y + f
export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];
export const times = (m: Mat, n: Mat): Mat => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const applyMat = (m: Mat, [x, y]: V2): V2 => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

const CURVE_STEPS = 16, ARC_STEP = Math.PI / 24, MIN_AREA = 1e-4;                 // 7.5° steps: a round icon reads round
const nums = (s: string) => (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);

/** A transform attribute as one matrix (matrix, translate, scale, rotate, skewX, skewY, left to right). */
export function parseTransform(t: string | null | undefined): Mat {
  let m = IDENTITY;
  for (const [, name, args] of (t ?? "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = nums(args), r = ((a[0] ?? 0) * Math.PI) / 180;
    let n: Mat = IDENTITY;
    if (name === "matrix" && a.length >= 6) n = a.slice(0, 6) as Mat;
    else if (name === "translate") n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0];
    else if (name === "scale") n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0];
    else if (name === "rotate") {
      const c = Math.cos(r), s = Math.sin(r), cx = a[1] ?? 0, cy = a[2] ?? 0;
      n = times(times([1, 0, 0, 1, cx, cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
    } else if (name === "skewX") n = [1, 0, Math.tan(r), 1, 0, 0];
    else if (name === "skewY") n = [1, Math.tan(r), 0, 1, 0, 0];
    m = times(m, n);
  }
  return m;
}

/** Path data as its closed outlines, each a list of points (curves and arcs in short straight steps). */
export function parsePath(d: string): V2[][] {
  const tokens = d.match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/gi) ?? [];
  const out: V2[][] = [];
  let i = 0, cmd = "", cur: V2 = [0, 0], start: V2 = [0, 0], ring: V2[] = [], lastCtrl: V2 | null = null, lastCmd = "";
  const num = () => Number(tokens[i++]);
  const close = () => { if (ring.length >= 3) out.push(ring); ring = []; };
  const at = (x: number, y: number, rel: boolean): V2 => (rel ? [cur[0] + x, cur[1] + y] : [x, y]);
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i])) cmd = tokens[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === "Z") { close(); cur = start; lastCtrl = null; lastCmd = C; continue; }
    if (C === "M") { close(); cur = at(num(), num(), rel); start = cur; ring = [cur]; cmd = rel ? "l" : "L"; lastCtrl = null; lastCmd = "M"; continue; }
    if (C === "L") { cur = at(num(), num(), rel); ring.push(cur); }
    else if (C === "H") { const x = num(); cur = [rel ? cur[0] + x : x, cur[1]]; ring.push(cur); }
    else if (C === "V") { const y = num(); cur = [cur[0], rel ? cur[1] + y : y]; ring.push(cur); }
    else if (C === "C" || C === "S") {
      const c1: V2 = C === "C" ? at(num(), num(), rel) : lastCtrl && "CS".includes(lastCmd) ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur;
      const c2 = at(num(), num(), rel), end = at(num(), num(), rel), p0 = cur;
      for (let k = 1; k <= CURVE_STEPS; k++) { const t = k / CURVE_STEPS, u = 1 - t; ring.push([u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * end[0], u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * end[1]]); }
      cur = end; lastCtrl = c2; lastCmd = C; continue;
    } else if (C === "Q" || C === "T") {
      const c: V2 = C === "Q" ? at(num(), num(), rel) : lastCtrl && "QT".includes(lastCmd) ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur;
      const end = at(num(), num(), rel), p0 = cur;
      for (let k = 1; k <= CURVE_STEPS; k++) { const t = k / CURVE_STEPS, u = 1 - t; ring.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * end[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * end[1]]); }
      cur = end; lastCtrl = c; lastCmd = C; continue;
    } else if (C === "A") {
      const rx = num(), ry = num(), rot = num(), large = num(), sweep = num(), end = at(num(), num(), rel);
      ring.push(...arcPoints(cur, end, rx, ry, rot, !!large, !!sweep));
      cur = end;
    } else { i++; continue; }                                            // an unknown command: skip a number
    lastCtrl = null; lastCmd = C;
  }
  close();
  return out;
}

type Arc = { cx: number; cy: number; rx: number; ry: number; c: number; s: number; t0: number; dt: number };
/** An SVG arc (endpoint form) by way of its centre (SVG spec, appendix F.6); null when it is a straight line. */
function arcCenter(from: V2, to: V2, rx0: number, ry0: number, rotDeg: number, large: boolean, sweep: boolean): Arc | null {
  let rx = Math.abs(rx0), ry = Math.abs(ry0);
  if (!rx || !ry || (from[0] === to[0] && from[1] === to[1])) return null;
  const phi = (rotDeg * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (from[0] - to[0]) / 2, dy = (from[1] - to[1]) / 2, x1 = c * dx + s * dy, y1 = -s * dx + c * dy;
  const k = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (k > 1) { rx *= Math.sqrt(k); ry *= Math.sqrt(k); }
  const sq = Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1));
  const f = (large === sweep ? -1 : 1) * Math.sqrt(sq), cx1 = (f * rx * y1) / ry, cy1 = (-f * ry * x1) / rx;
  const cx = c * cx1 - s * cy1 + (from[0] + to[0]) / 2, cy = s * cx1 + c * cy1 + (from[1] + to[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t0 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
  return { cx, cy, rx, ry, c, s, t0, dt };
}
const arcAt = (a: Arc, t: number): V2 => [a.cx + a.rx * Math.cos(t) * a.c - a.ry * Math.sin(t) * a.s, a.cy + a.rx * Math.cos(t) * a.s + a.ry * Math.sin(t) * a.c];
const arcTangent = (a: Arc, t: number): V2 => [-a.rx * Math.sin(t) * a.c - a.ry * Math.cos(t) * a.s, -a.rx * Math.sin(t) * a.s + a.ry * Math.cos(t) * a.c];

/** An SVG arc as points after `from` (7.5° steps). */
function arcPoints(from: V2, to: V2, rx0: number, ry0: number, rotDeg: number, large: boolean, sweep: boolean): V2[] {
  const a = arcCenter(from, to, rx0, ry0, rotDeg, large, sweep);
  if (!a) return [to];
  const n = Math.max(2, Math.ceil(Math.abs(a.dt) / ARC_STEP));
  return Array.from({ length: n }, (_, j) => arcAt(a, a.t0 + (a.dt * (j + 1)) / n));
}

/** An SVG arc as cubic Béziers of at most 90° each: [control 1, control 2, end] per piece. */
function arcCubics(from: V2, to: V2, rx0: number, ry0: number, rotDeg: number, large: boolean, sweep: boolean): Array<[V2, V2, V2]> {
  const a = arcCenter(from, to, rx0, ry0, rotDeg, large, sweep);
  if (!a) return [[from, to, to]];
  const n = Math.max(1, Math.ceil(Math.abs(a.dt) / (Math.PI / 2))), step = a.dt / n, k = (4 / 3) * Math.tan(step / 4);
  return Array.from({ length: n }, (_, j) => {
    const t1 = a.t0 + step * j, t2 = t1 + step, p1 = arcAt(a, t1), p2 = arcAt(a, t2), d1 = arcTangent(a, t1), d2 = arcTangent(a, t2);
    return [[p1[0] + k * d1[0], p1[1] + k * d1[1]], [p2[0] - k * d2[0], p2[1] - k * d2[1]], j === n - 1 ? to : p2] as [V2, V2, V2];
  });
}

/**
 * Path data as Bézier rings that keep their curves (2D mode: a dropped icon stays editable with the pen tools).
 * Lines are corner anchors, C/S/Q/T stay curves (quadratics raised to cubics), arcs become cubics of ≤ 90°.
 */
export function parsePathRings(d: string): PathRing[] {
  const tokens = d.match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/gi) ?? [];
  const out: PathRing[] = [];
  let i = 0, cmd = "", cur: V2 = [0, 0], start: V2 = [0, 0], anchors: Anchor[] = [], lastCtrl: V2 | null = null, lastCmd = "";
  const num = () => Number(tokens[i++]);
  const at = (x: number, y: number, rel: boolean): V2 => (rel ? [cur[0] + x, cur[1] + y] : [x, y]);
  const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
  const curveTo = (c1: V2, c2: V2, end: V2) => {
    const last = anchors[anchors.length - 1];
    anchors[anchors.length - 1] = { ...last, out: sub(c1, last.p) };
    anchors.push({ p: end, in: sub(c2, end), kind: "corner" });
  };
  const close = (closed: boolean) => {
    if (anchors.length >= 2) {
      const first = anchors[0], last = anchors[anchors.length - 1];
      if (closed && anchors.length > 1 && Math.hypot(first.p[0] - last.p[0], first.p[1] - last.p[1]) < 1e-6) {
        anchors[0] = { ...first, in: last.in }; anchors.pop();                  // the closing point is the first anchor again
      }
      if (anchors.length >= (closed ? 3 : 2)) out.push({ anchors: anchors.map(kindByHandles), closed });
    }
    anchors = [];
  };
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i])) cmd = tokens[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === "Z") { close(true); cur = start; lastCtrl = null; lastCmd = C; continue; }
    if (C === "M") { close(false); cur = at(num(), num(), rel); start = cur; anchors = [{ p: cur, kind: "corner" }]; cmd = rel ? "l" : "L"; lastCtrl = null; lastCmd = "M"; continue; }
    if (C === "L") { cur = at(num(), num(), rel); anchors.push({ p: cur, kind: "corner" }); }
    else if (C === "H") { const x = num(); cur = [rel ? cur[0] + x : x, cur[1]]; anchors.push({ p: cur, kind: "corner" }); }
    else if (C === "V") { const y = num(); cur = [cur[0], rel ? cur[1] + y : y]; anchors.push({ p: cur, kind: "corner" }); }
    else if (C === "C" || C === "S") {
      const c1: V2 = C === "C" ? at(num(), num(), rel) : lastCtrl && "CS".includes(lastCmd) ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur;
      const c2 = at(num(), num(), rel), end = at(num(), num(), rel);
      curveTo(c1, c2, end); cur = end; lastCtrl = c2; lastCmd = C; continue;
    } else if (C === "Q" || C === "T") {
      const q: V2 = C === "Q" ? at(num(), num(), rel) : lastCtrl && "QT".includes(lastCmd) ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur;
      const end = at(num(), num(), rel);
      curveTo([cur[0] + (2 / 3) * (q[0] - cur[0]), cur[1] + (2 / 3) * (q[1] - cur[1])], [end[0] + (2 / 3) * (q[0] - end[0]), end[1] + (2 / 3) * (q[1] - end[1])], end);
      cur = end; lastCtrl = q; lastCmd = C; continue;
    } else if (C === "A") {
      const rx = num(), ry = num(), rot = num(), large = num(), sweep = num(), end = at(num(), num(), rel);
      for (const [c1, c2, e] of arcCubics(cur, end, rx, ry, rot, !!large, !!sweep)) curveTo(c1, c2, e);
      cur = end;
    } else { i++; continue; }
    lastCtrl = null; lastCmd = C;
  }
  close(false);
  return out;
}

/** An anchor's kind from its handles: on one line = smooth (same length = symmetric), else corner. */
function kindByHandles(a: Anchor): Anchor {
  const i = a.in, o = a.out;
  if (!i || !o) return a;
  const li = Math.hypot(i[0], i[1]), lo = Math.hypot(o[0], o[1]);
  if (li < 1e-9 || lo < 1e-9) return a;
  const cross = (i[0] * o[1] - i[1] * o[0]) / (li * lo), dotp = (i[0] * o[0] + i[1] * o[1]) / (li * lo);
  if (Math.abs(cross) > 1e-3 || dotp > 0) return a;
  return { ...a, kind: Math.abs(li - lo) < 1e-6 * Math.max(li, lo) ? "symmetric" : "smooth" };
}

/** Closed Bézier rings nested into shapes with holes (even-odd, tested on their flattened outlines). */
export function nestRings(rings: readonly PathRing[]): ShapePath[] {
  const closed = rings.filter((r) => r.closed), flat = closed.map((r) => flatten(r));
  const keep = flat.map((f, i) => i).filter((i) => flat[i].length >= 3 && Math.abs(area(flat[i])) > MIN_AREA);
  const size = new Map(keep.map((i) => [i, Math.abs(area(flat[i]))]));
  const holders = new Map(keep.map((i) => [i, keep.filter((j) => j !== i && size.get(j)! > size.get(i)! && inside(flat[j], flat[i]))]));
  const shapes = new Map<number, ShapePath>();
  for (const i of keep) if (holders.get(i)!.length % 2 === 0) shapes.set(i, { outer: closed[i], holes: [] });
  for (const i of keep) {
    if (holders.get(i)!.length % 2 === 0) continue;
    const owner = holders.get(i)!.filter((j) => shapes.has(j)).sort((a, b) => size.get(a)! - size.get(b)!)[0];
    if (owner !== undefined) shapes.get(owner)!.holes.push(closed[i]);
  }
  return [...shapes.values()];
}

/** The basic shapes as path data (a line draws nothing: it has no inside). */
export function shapePath(tag: string, a: (name: string) => number): string | null {
  if (tag === "rect") {
    const x = a("x"), y = a("y"), w = a("width"), h = a("height");
    if (!(w > 0 && h > 0)) return null;
    let rx = a("rx") || a("ry"), ry = a("ry") || a("rx");
    rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
    if (!rx || !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
    return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
  }
  if (tag === "circle" || tag === "ellipse") {
    const cx = a("cx"), cy = a("cy"), rx = tag === "circle" ? a("r") : a("rx"), ry = tag === "circle" ? a("r") : a("ry");
    if (!(rx > 0 && ry > 0)) return null;
    return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
  }
  return null;
}
export const pointsPath = (points: string) => { const n = nums(points); return n.length >= 6 ? "M" + n.join(" ") + "Z" : null; };

/** Points that add nothing taken out: repeats, and the last when it is the first again. */
export function tidy(r: readonly V2[]): V2[] {
  const out: V2[] = [];
  for (const p of r) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push(p); }
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-6) out.pop();
  return out;
}

/**
 * Closed outlines as filled profiles: an outline inside an even number of others is filled, inside an odd number a hole
 * in the nearest one round it (the even-odd rule; icons drawn with the non-zero rule mostly mean the same).
 */
export function profilesOf(rings: readonly V2[][]): Profile[] {
  const rs = rings.map(tidy).filter((r) => r.length >= 3 && Math.abs(area(r)) > MIN_AREA);
  const size = rs.map((r) => Math.abs(area(r)));
  const holders = rs.map((r, i) => rs.flatMap((o, j) => (j !== i && size[j] > size[i] && inside(o, r) ? [j] : [])));
  const profiles = new Map<number, Profile>();
  rs.forEach((r, i) => { if (holders[i].length % 2 === 0) profiles.set(i, { outer: r, holes: [] }); });
  rs.forEach((r, i) => {
    if (holders[i].length % 2 === 0) return;
    const owner = holders[i].filter((j) => profiles.has(j)).sort((a, b) => size[a] - size[b])[0];
    if (owner !== undefined) profiles.get(owner)!.holes.push(r);
  });
  return [...profiles.values()];
}
/** Whether ring b lies inside ring a (tested at b's middle-most point: its first point can sit on a's edge). */
function inside(a: readonly V2[], b: readonly V2[]): boolean {
  const mx = b.reduce((s, p) => s + p[0], 0) / b.length, my = b.reduce((s, p) => s + p[1], 0) / b.length;
  const test = (p: V2) => { let c = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) { const [xi, yi] = a[i], [xj, yj] = a[j]; if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const votes = [b[0], b[Math.floor(b.length / 3)], b[Math.floor((2 * b.length) / 3)]].filter(test).length;
  return votes >= 2 || (votes === 1 && test([mx, my]));
}

/**
 * The filled outlines of a simple SVG given as text, without a browser (the doc CLI): the paths and basic shapes of an
 * icon drawn filled (Phosphor's "fill" set: one path, no transforms), each element's outlines nested on their own.
 */
export function outlinesOfText(svg: string): Profile[] {
  const attrs = (tag: string) => Object.fromEntries([...tag.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const out: Profile[] = [];
  for (const m of svg.matchAll(/<(path|rect|circle|ellipse|polygon)\b([^>]*)\/?>/g)) {
    const a = attrs(m[2]);
    if (a.fill === "none") continue;
    const num = (k: string) => parseFloat(a[k] ?? "0") || 0;
    const d = m[1] === "path" ? a.d : m[1] === "polygon" ? pointsPath(a.points ?? "") : shapePath(m[1], num);
    if (d) out.push(...profilesOf(parsePath(d)));
  }
  return out;
}
