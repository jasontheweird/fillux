import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanGradient, type Gradient } from "../src/scene/gradient";
import { grainOn, MAX_GRAINS, sprayLayers } from "../src/scene/spray";
import type { Doc, ProfileShape } from "../editor/model";
import { docFromSvg, filledSvg } from "../editor/filled-svg";
import { checkDoc } from "../editor/doc-check";

// a gradient that breaks up into grains.
const g: Gradient = { angle: 0, stops: [{ at: 0, color: "#FF3B21" }, { at: 1, color: "#FFDE23" }], grain: 1 };
type P = [number, number];
const region: P[][][] = [[[[0, 0], [200, 0], [200, 100], [0, 100]], [[80, 30], [120, 30], [120, 70], [80, 70]]]];
const box: [number, number, number, number] = [0, 0, 200, 100];
const rings = (d: string): P[][] => d.split(/z/i).filter(Boolean).map((r) => {
  if (r.includes("L")) return r.slice(1).split("L").map((p) => p.split(" ").map(Number) as P);
  const [m, l] = r.slice(1).split("l"), n = l.split(" ").map(Number), out = [m.split(" ").map(Number) as P];
  for (let i = 0; i < n.length; i += 2) out.push([out[out.length - 1][0] + n[i], out[out.length - 1][1] + n[i + 1]]);
  return out;
});
const area = (r: P[]) => Math.abs(r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0)) / 2;

test("ground, second colour past halfway, then the grains; all inside the region when cut", () => {
  const l = sprayLayers(g, box, region, 3, true);
  assert.deepEqual(l.map((q) => q.color), ["#FF3B21", "#FFDE23", "#FFDE23", "#FF3B21"]);
  for (const p of l.flatMap((q) => rings(q.d)).flat()) {
    assert.ok(p[0] >= -0.1 && p[0] <= 200.1 && p[1] >= -0.1 && p[1] <= 100.1);
    assert.ok(!(p[0] > 80.2 && p[0] < 119.8 && p[1] > 30.2 && p[1] < 69.8), "nothing in the hole");
  }
});

test("the grains thicken evenly: a tenth of the way about a tenth is covered, halfway about half", () => {
  const whole: P[][][] = [[[[0, 0], [400, 0], [400, 400], [0, 400]]]], [, , grains] = sprayLayers(g, [0, 0, 400, 400], whole, 3, true);
  const share = (x0: number, x1: number) => {                                  // counted on a fine grid, as grains may overlap
    const own = rings(grains.d).filter((r) => r.some((p) => p[0] > x0 - 5 && p[0] < x1 + 5));
    let hit = 0, all = 0;
    for (let x = x0; x < x1; x += 1.7) for (let y = 3; y < 200; y += 1.7) { all++; if (own.some((r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; })) hit++; }
    return hit / all;
  };
  const early = share(30, 50), late = share(170, 190);
  assert.ok(Math.abs(early - 0.1) < 0.04, `${early}`);
  assert.ok(Math.abs(late - 0.45) < 0.1, `${late}`);
});

test("moving a stop leaves the grains where they are", () => {
  const a = new Set(rings(sprayLayers(g, box, region, 3, false)[2].d).map((r) => r.map((p) => p.map((v) => Math.round(v * 10))).join())), b = rings(sprayLayers({ ...g, stops: [g.stops[0], { ...g.stops[1], at: 0.9 }] }, box, region, 3, false)[2].d).map((r) => r.map((p) => p.map((v) => Math.round(v * 10))).join());
  assert.ok(b.filter((r) => a.has(r)).length > 0.8 * a.size * 0.9);
});

test("too many grains: they are drawn coarser", () => {
  const big: P[][][] = [[[[0, 0], [3000, 0], [3000, 3000], [0, 3000]]]], { size, capped } = grainOn(big, 2);
  assert.ok(capped);
  const n = sprayLayers(g, [0, 0, 3000, 3000], big, size, true).slice(2).reduce((t, l) => t + rings(l.d).length, 0);
  assert.ok(n > MAX_GRAINS * 0.8 && n < MAX_GRAINS * 1.2, `${n}`);
  assert.ok(!grainOn(region, 3).capped);
});

test("three stops, and two stops at one place, still draw", () => {
  const l = sprayLayers({ ...g, stops: [{ at: 0, color: "#000000" }, { at: 0.5, color: "#FFFFFF" }, { at: 0.5, color: "#FF3B21" }, { at: 1, color: "#FFDE23" }] }, box, region, 3, true);
  assert.ok(l.every((q) => q.d.length && !/NaN|Infinity/.test(q.d)));
  assert.equal(l.reduce((t, q) => t + rings(q.d).filter((r) => area(r) > 20000).length, 0), 0);
});

test("a file holds plain paths, no gradient; it opens again with its spray, and a wrong grain is named", () => {
  assert.equal(cleanGradient(g)!.grain, 1);
  assert.equal(cleanGradient({ ...g, grain: -1 })!.grain, undefined);
  const s: ProfileShape = { id: 1, kind: "profile", fill: "#FF3B21", radius: 0, thickness: 30, gradient: g, stroke: { width: 1, fill: "#000000" }, profile: { outer: [[0, 0], [60, 0], [60, 60], [0, 60]], holes: [] }, plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] } };
  const doc: Doc = { nextId: 2, shapes: [s] }, svg = filledSvg(doc, "t");
  assert.ok(!svg.includes("linearGradient") && svg.includes("spray 1"));
  assert.ok(svg.lastIndexOf("top 1 spray") < svg.indexOf("top 1 outline"));
  assert.ok(!/id="[^"]*top 1" [^>]*stroke/.test(svg), "no line of the ground colour round a spray");
  assert.deepEqual(docFromSvg(svg)!.shapes, doc.shapes);
  assert.deepEqual(checkDoc(doc), []);
  assert.ok(checkDoc({ ...doc, shapes: [{ ...s, gradient: { ...g, grain: 0 } }] }).some((m) => m.includes("grain")));
});
