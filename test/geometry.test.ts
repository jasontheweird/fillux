import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, SlopeCam, groundSlope, footprint, box, facing, proj, depth, kForSlope, fit, fitBox } from "../src/core/iso";

const count = (d: string, ch = "M") => d.split(ch).length - 1;

test("default camera draws a ground axis at 29 degrees", () => {
  assert.ok(Math.abs(groundSlope(SlopeCam(2)) - 29) < 1e-9);
});

test("camera slope is a parameter, 27 to 31 degrees round-trips", () => {
  for (const d of [22, 27, 29, 30, 31]) assert.ok(Math.abs(groundSlope(SlopeCam(1, d)) - d) < 1e-9);
  assert.ok(Math.abs(kForSlope(30) - 0.57735) < 1e-4);
});




test("a footprint turned 90 degrees swaps its extents", () => {
  const ext = (r: number) => {
    const us = footprint(0, 0, 60, 20, 0, r).ring.map((q) => q.u), vs = footprint(0, 0, 60, 20, 0, r).ring.map((q) => q.v);
    return [Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs)];
  };
  const [a, b] = ext(0), [c, d] = ext(90);
  assert.ok(Math.abs(a - d) < 1e-9 && Math.abs(b - c) < 1e-9);
});

test("corner radius is clamped to half the short side", () => {
  const fp = footprint(0, 0, 10, 4, 99);
  const us = fp.ring.map((q) => q.u);
  assert.ok(Math.max(...us) <= 5 + 1e-9);
});

test("nearer ground points have larger depth, so painting ascending is back to front", () => {
  const C = SlopeCam(2);
  assert.ok(depth(C, 10, 10) > depth(C, 0, 0));
  assert.ok(depth(C, -10, -10) < depth(C, 0, 0));
});

test("fit centres the drawing on the requested point", () => {
  const C = SlopeCam(2);
  fit(C, [[0, 0, 0], [50, 0, 0], [0, 50, 0], [50, 50, 30]], 200, 160);
  const P = proj(C), pts = [[0, 0, 0], [50, 0, 0], [0, 50, 0], [50, 50, 30]].map((p) => P(p[0], p[1], p[2]));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 200) < 1e-9);
  assert.ok(Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - 160) < 1e-9);
});

test("fitBox draws the points as large as the frame allows, centred", () => {
  const C = SlopeCam(1), pts: Array<[number, number, number]> = [[0, 0, 0], [80, 0, 0], [0, 80, 0], [80, 80, 60]];
  fitBox(C, pts, 200, 160, 300, 250);
  const P = proj(C), q = pts.map((p) => P(p[0], p[1], p[2]));
  const xs = q.map((v) => v[0]), ys = q.map((v) => v[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  assert.ok(w <= 300 + 1e-6 && h <= 250 + 1e-6);
  assert.ok(Math.abs(w - 300) < 1e-6 || Math.abs(h - 250) < 1e-6, "one side touches the frame");
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 200) < 1e-6);
});



const segments = (d: string) => d.split("M").filter(Boolean).flatMap((sub) => {
  const closed = sub.includes("Z");
  const pts = sub.replace("Z", "").split("L").map((p) => p.trim().split(" ").map(Number));
  if (closed) pts.push(pts[0]);
  return pts.slice(1).map((p, i) => [pts[i], p]);
});
/** length two segments share when they lie on one line */
function shared([a, b]: number[][], [c, d]: number[][]) {
  const ux = b[0] - a[0], uy = b[1] - a[1], L = Math.hypot(ux, uy);
  if (L < 1e-9) return 0;
  const cross = (p: number[]) => Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux) / L;
  if (cross(c) > 0.05 || cross(d) > 0.05) return 0;
  const t = (p: number[]) => ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / L;
  const lo = Math.max(0, Math.min(t(c), t(d))), hi = Math.min(L, Math.max(t(c), t(d)));
  return Math.max(0, hi - lo);
}

for (const [name, r, az] of [["sharp", 0, 45], ["rounded", 4, 45], ["rounded, turned camera", 6, 49.3]] as const) {
  test(`every edge is drawn once: no two lines lie on top of each other (${name})`, () => {
    const C = Cam(az, 0.52, 2), P = proj(C), b = box(P, facing(C), footprint(0, 0, 60, 14, r), 0, 40);
    const s = segments(b.edges);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++)
      assert.ok(shared(s[i], s[j]) < 0.5, `segments ${i} and ${j} overlap by ${shared(s[i], s[j]).toFixed(2)}`);
  });
}

test("a sharp box at 45 degrees: lid, base front, two silhouette verticals and the near vertical", () => {
  const C = SlopeCam(2), P = proj(C), b = box(P, facing(C), footprint(0, 0, 40, 40, 0), 0, 20);
  assert.equal(count(b.sil, "Z"), 1, "the outline is one closed fill path");
  assert.equal(count(b.edges, "Z"), 1, "the lid is closed");
  assert.equal(count(b.edges, "M"), 5, "lid, base run, 2 silhouette verticals, 1 near vertical");
});

test("a rounded box gets one vertical per visible corner, not one per arc sample", () => {
  const C = SlopeCam(2), P = proj(C), b = box(P, facing(C), footprint(0, 0, 40, 40, 4), 0, 20);
  assert.equal(count(b.edges, "M"), 5);
});
