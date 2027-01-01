import { test } from "node:test";
import assert from "node:assert/strict";
import { along, endsOnScreen, gradientBar, stepped, withEnds, type Box } from "../editor/gradient-bar";
import { cleanGradient, gradientDef, gradientEnds, toneGradient, type Gradient } from "../src/scene/gradient";

// the gradient's direction is dragged on the object, not only typed.
const G: Gradient = { angle: 0, stops: [{ at: 0, color: "#FF0000" }, { at: 1, color: "#0000FF" }] }, B: Box = [100, 100, 300, 200];
function bar(g0 = G) {
  let g = g0, picked = 0;
  const steps: boolean[] = [];
  const t = gradientBar({ get: () => ({ g, box: B, picked }), set: (n, first, p) => { if (n !== g) steps.push(first); g = n; if (p !== undefined) picked = p; }, render: () => {}, say: () => {} });
  return { t, steps, g: () => g, picked: () => picked };
}

test("the ends lie where the gradient runs; dragging one sets the line and the angle, and the line is what is drawn", () => {
  assert.deepEqual(endsOnScreen(G, B), [[100, 150], [300, 150]]);
  const { t, g, steps } = bar();
  assert.equal(t.down([300, 150]), true); t.move([250, 120], false); t.move([200, 100], false); t.up();
  assert.deepEqual(endsOnScreen(g(), B), [[100, 150], [200, 100]]);
  assert.deepEqual(steps, [true, false]);                                       // one undo step
  assert.equal(g().angle, 45);                                                  // as the Angle field counts: half the box each way
  assert.match(gradientDef("a", g(), B), /x1="100" y1="150" x2="200" y2="100"/);
});

test("the bar moves as a whole; a click on it adds a stop; a stop slides along and the stops stay in order", () => {
  const a = bar(); a.t.down([170, 150]); a.t.move([190, 170], false); a.t.up();
  assert.deepEqual(endsOnScreen(a.g(), B), [[120, 170], [320, 170]]);
  const b = bar(); b.t.down([200, 150]); b.t.up();
  assert.deepEqual(b.g().stops.map((s) => s.at), [0, 0.5, 1]); assert.equal(b.g().stops[1].color, "#800080"); assert.equal(b.picked(), 1);
  b.t.down([200, 164]); b.t.move([400, 164], false); b.t.up();                  // stops lie 14 px beside the bar
  assert.deepEqual(b.g().stops.map((s) => s.at), [0, 1, 1]);
  assert.equal(b.t.down([200, 400]), false);
});

test("Shift steps by 15°; hand-set ends survive checking and shading, and a bad line is dropped", () => {
  const p = stepped([0, 0], [100, 30]);
  assert.ok(Math.abs(Math.atan2(p[1], p[0]) * 180 / Math.PI - 15) < 1e-6);
  const g = withEnds(G, B, [100, 100], [300, 200]);
  assert.deepEqual(cleanGradient(g), g); assert.deepEqual(toneGradient(g, "left").line, g.line); assert.deepEqual(gradientEnds(g), [0, 0, 1, 1]);
  assert.equal(cleanGradient({ ...G, line: [0, 1] })!.line, undefined);
  assert.equal(along([[0, 0], [10, 0]], [20, 5]).t, 1);
});

test("gradient markup holds numbers and colours only, whatever it is given", () => {
  const sneaky = '0"/><image onerror="alert(1)"/>' as unknown as number;
  const out = gradientDef("a", { angle: 0, stops: [{ at: sneaky, color: sneaky as unknown as string }, { at: 1, color: "#0000FF" }], line: [sneaky, 0, 1, 1] });
  assert.ok(!out.includes("onerror"), out);
});
