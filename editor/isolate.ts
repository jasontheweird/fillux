import type { Projector } from "../src/core/iso";
import { add, dot, meshPoints, scale, sub, type Mesh, type Plane, type V3 } from "../src/model/geom";
import { smoothSurfaces } from "../src/model/fill";
import type { Facing } from "./view-gizmo";
import { meshOf, translate, type Doc, type ProfileShape, type Shape } from "./model";
import { chainOf, groupSelection, membersOf } from "./groups";
import { rotateShapeBy, type Turn3 } from "./rotate";

/**
 * Isolation mode: double-click a flat face of an object to draw on it, seen straight on, to decorate
 * the object. The view turns to face that face, new shapes go on its plane, the other objects are dimmed and locked, and
 * on leaving, what was drawn is grouped with the object, so it moves and turns with it. Shapes drawn past the face's edge
 * are kept as drawn. Only flat faces: a round side has no single plane to draw on.
 */

/** How far off the face new shapes sit, so they are always drawn over it rather than tying with it. */
export const LIFT = 0.05;
const FLAT_COS = 0.9999, MAX_K = 0.9999;

const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The view that looks straight at a face whose outward normal is `n` (the camera's toward-viewer direction is `n`). */
export function faceOn(n: V3): Facing {
  const f = norm(n), k = Math.max(-MAX_K, Math.min(MAX_K, f[2]));
  // a lid, straight up or down: turned as the 2D view, so a drawing on it is the same way up there (a normal of -0 gave 180°)
  return { az: Math.abs(f[2]) > MAX_K ? 0 : (Math.atan2(f[0], f[1]) * 180) / Math.PI, k };
}

/**
 * The plane to draw on for the face under the pointer: `n` is that face's outward normal (as picked). Null when the
 * face is part of a curved surface. u is screen right and v screen up in the face-on view, n = u × v, as the Front
 * view's plane; its origin is the face's middle, lifted a hair towards the viewer.
 */
export function facePlane(mesh: Mesh, n: V3): Plane | null {
  const f = norm(n), i = mesh.faces.findIndex((q) => dot(norm(q.n), f) > FLAT_COS);
  if (i < 0) return null;
  // a curved surface (a disc's rim, a rounded corner) holds facets that point other ways: no single plane
  const surf = smoothSurfaces(mesh, f), key = surf[i].n.join();
  const same = mesh.faces.filter((_, k) => surf[k].n.join() === key);
  if (same.some((q) => dot(norm(q.n), f) < FLAT_COS)) return null;
  const pts = same.flatMap((q) => q.outer), c = pts.reduce<V3>((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((x) => x / pts.length) as V3;
  const up: V3 = Math.abs(f[2]) > MAX_K ? [0, f[2] > 0 ? 1 : -1, 0] : [0, 0, 1];
  const u = norm(cross(f, up)), v = norm(cross(u, f));
  return { o: [c[0] + f[0] * LIFT, c[1] + f[1] * LIFT, c[2] + f[2] * LIFT], u, v, n: cross(u, v) };
}

/** The way a flat thing is read: screen right, screen up, and towards the viewer, as world directions. */
type Reading = { right: V3; up: V3; out: V3 };
const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
/** How the isolated face is seen by the camera that looks straight at it. */
export function readingOf(pl: Plane, P: Projector): Reading {
  const o = P(...pl.o), at = (d: V3) => P(...add(pl.o, d));
  return { right: at(pl.u)[0] >= o[0] ? pl.u : neg(pl.u), up: at(pl.v)[1] <= o[1] ? pl.v : neg(pl.v), out: neg(pl.n) };
}
/** How copied shapes were read: lying on the floor, as from above; a picture or a text by its own axes; else from the side Iso sees. */
function readingOfShape(s: ProfileShape): Reading {
  const { u, v } = s.plane, n = norm(s.plane.n), axes = s.image?.axes ?? s.text?.axes;
  if (Math.abs(n[2]) > FLAT_COS) return { right: [1, 0, 0], up: [0, -1, 0], out: [0, 0, 1] };
  if (axes) { const right = axes[0] > 0 ? u : neg(u), up = axes[1] > 0 ? v : neg(v); return { right, up, out: neg(cross(right, up)) }; }
  const out = s.on === undefined ? dot(n, [1, 1, 1]) > 0 : !!s.out;            // Iso looks from +x +y +z
  return { right: u, up: out ? neg(v) : v, out: out ? n : neg(n) };
}
/** Whether these shapes lie wholly past the edge of the face. */
function beside(shapes: readonly Shape[], face: Plane, edge: readonly V3[]): boolean {
  const pts = shapes.flatMap((s) => meshPoints(meshOf(s))), reach = (of: readonly V3[], d: V3) => { const k = of.map((p) => dot(p, d)); return [Math.min(...k), Math.max(...k)]; };
  return edge.length > 0 && [face.u, face.v].some((d) => { const [a0, a1] = reach(pts, d), [b0, b1] = reach(edge, d); return a1 <= b0 || b1 <= a0; });
}
/**
 * Shapes pasted while a face is isolated lie on that face, in its middle, read as they were. Null when they are there already, or nothing in them is
 * flat or extruded from a plane. `edge`: the face's points; what lies beside the face, on its level, is not on it (a
 * picture on the floor next to a flat circle). `centreOn`: the shapes whose middle goes to the face's (a clip group: its mask).
 */
export function layOnFace(shapes: readonly Shape[], face: Plane, to: Reading, centreOn: readonly Shape[] = shapes, edge: readonly V3[] = []): ((s: Shape) => Shape) | null {
  const first = shapes.find((s): s is ProfileShape => s.kind === "profile" && !!s.image) ?? shapes.find((s): s is ProfileShape => s.kind === "profile");
  if (!first) return null;
  if (Math.abs(dot(norm(first.plane.n), norm(face.n))) > FLAT_COS && Math.abs(dot(sub(first.plane.o, face.o), face.n)) < 2 * LIFT && !beside(centreOn, face, edge)) return null;
  const from = readingOfShape(first), axis = (i: 0 | 1 | 2): V3 => [0, 1, 2].map((j) => to.right[i] * from.right[j] + to.up[i] * from.up[j] + to.out[i] * from.out[j]) as V3;
  const turn: Turn3 = [axis(0), axis(1), axis(2)], pts = centreOn.flatMap((s) => meshPoints(meshOf(s))), span = (d: V3) => { const k = pts.map((p) => dot(p, d)); return [Math.min(...k), Math.max(...k)]; };
  const [r0, r1] = span(from.right), [u0, u1] = span(from.up), low = Math.min(...shapes.flatMap((s) => meshPoints(meshOf(s))).map((p) => dot(p, from.out)));
  const middle = add(add(scale(from.right, (r0 + r1) / 2), scale(from.up, (u0 + u1) / 2)), scale(from.out, low));   // a solid stands on the face
  return (s) => translate(rotateShapeBy(s, turn, middle), sub(face.o, middle));
}

/**
 * The shapes drawn in isolation (`added`) joined to the object: into the object's own group when it has one, otherwise
 * one new group holding the object and them (inside any group round the object). One group level, however often; groups
 * among them (a clip group) go in whole. `outward`: the isolated face's outward normal.
 */
export function attach(doc: Doc, objectId: number, added: readonly number[], outward?: V3): Doc {
  const obj = doc.shapes.find((s) => s.id === objectId), ids = new Set(added.filter((id) => doc.shapes.some((s) => s.id === id)));
  if (!obj || !ids.size) return doc;
  const marked: Doc = { ...doc, shapes: doc.shapes.map((s) => {                 // painted over it (decals.ts)
    if (!ids.has(s.id)) return s;
    const { out: _o, ...own } = s;
    return { ...own, on: objectId, ...(outward && s.kind === "profile" && dot(s.plane.n, outward) > 0 ? { out: true } : {}) } as Shape;
  }) };
  const own = chainOf(marked, obj.group)[0];
  if (own === undefined) return groupSelection(marked, new Set([objectId, ...ids]));
  const whole = (s: Shape) => chainOf(marked, s.group).filter((g) => membersOf(marked, g).every((i) => ids.has(i))).pop(), tops = new Set(marked.shapes.flatMap((s) => (ids.has(s.id) ? [whole(s)] : [])));
  return { ...marked, shapes: marked.shapes.map((s) => (ids.has(s.id) && whole(s) === undefined ? { ...s, group: own } : s)),
    ...(marked.groups ? { groups: marked.groups.map((g) => (tops.has(g.id) ? { ...g, parent: own } : g)) } : {}) };
}
