import { add, cross, norm, scale, type Face, type Mesh, type V3 } from "../src/model/geom";
import type { ProfileShape } from "./model";

/**
 * Ball: an ellipse made into a round solid, all the way round. The ellipse sets its width and depth
 * on its plane; the thickness (raised as usual) sets its height, and it rests on the plane. It is drawn as a fine
 * polyhedron: neighbouring faces meet at small angles, so the hidden-line pass draws only its outline (no creases).
 */
const LAT = 18, LON = 36;

export function ballMesh(s: ProfileShape): Mesh {
  const xs = s.profile.outer.map((p) => p[0]), ys = s.profile.outer.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const rx = (Math.max(...xs) - Math.min(...xs)) / 2, ry = (Math.max(...ys) - Math.min(...ys)) / 2, rz = Math.max(s.thickness, 0.01) / 2;
  const { u, v } = s.plane, n = norm(s.plane.n);
  const c = add(add(add(s.plane.o, u, cx), v, cy), n, rz);
  const at = (i: number, j: number): V3 => {                                   // i: from the bottom (0) to the top (LAT), j: round
    const phi = -Math.PI / 2 + (Math.PI * i) / LAT, th = (2 * Math.PI * j) / LON;
    return add(add(add(c, u, rx * Math.cos(phi) * Math.cos(th)), v, ry * Math.cos(phi) * Math.sin(th)), n, rz * Math.sin(phi));
  };
  const faces: Face[] = [];
  for (let i = 0; i < LAT; i++) for (let j = 0; j < LON; j++) {
    const a = at(i, j), b = at(i, j + 1), d = at(i + 1, j + 1), e = at(i + 1, j);
    // the poles close in triangles; the rest are quads, wound to face outward
    const ring = i === 0 ? [a, d, e] : i === LAT - 1 ? [a, b, e] : [a, b, d, e];
    faces.push({ outer: ring, holes: [], n: outward(ring, c) });
  }
  return { faces, corners: [] };
}

/** A face's normal (Newell), turned to point away from the centre. */
function outward(r: V3[], c: V3): V3 {
  let m: V3 = [0, 0, 0];
  for (let i = 0; i < r.length; i++) m = add(m, cross(r[i], r[(i + 1) % r.length]));
  const nn = norm(m), mid = scale(r.reduce((t, p) => add(t, p), [0, 0, 0] as V3), 1 / r.length);
  return nn[0] * (mid[0] - c[0]) + nn[1] * (mid[1] - c[1]) + nn[2] * (mid[2] - c[2]) >= 0 ? nn : scale(nn, -1);
}

/** The thickness a fresh ball takes: as tall as it is narrow, so a circle becomes a sphere. */
export function ballHeight(s: ProfileShape): number {
  const xs = s.profile.outer.map((p) => p[0]), ys = s.profile.outer.map((p) => p[1]);
  return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

