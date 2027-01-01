import { test } from "node:test";
import assert from "node:assert/strict";
import { Cam, proj } from "../src/core/iso";
import type { V2 } from "../src/model/geom";
import { drawingPlane, type Doc, type ProfileShape } from "../editor/model";
import { vectorTools, type VTool } from "../editor/vector-tools";
import { withPath } from "../editor/path-shape";
import { curvedSegments, flatten } from "../editor/bezier";

// a front camera: plane u (x) → screen x, plane v (z) → screen −y, 1 unit = 2 px, origin at (200, 200)
const C = Cam(0, 0, 2); C.ox = 200; C.oy = 200;
const P = proj(C);
const at = (u: number, v: number): V2 => [200 + u * 2, 200 - v * 2];

function harness() {
  let doc: Doc = { shapes: [], nextId: 1 }, selected = new Set<number>();
  const v = vectorTools({ doc: () => doc, setDoc: (d) => { doc = d; }, snapshot: () => {}, render: () => {}, say: () => {},
    cam: () => ({ P, C }), plane: () => drawingPlane("front"), grid: () => null, selected: () => selected, select: (ids) => { selected = ids; },
    pick: () => null, fill: () => "#4089ED" });
  const ev = (o: Partial<PointerEvent> = {}) => ({ altKey: false, shiftKey: false, ...o }) as PointerEvent;
  const click = (t: VTool, p: V2, o: Partial<PointerEvent> = {}) => { v.down(t, ev(o), p); v.up(t); };
  const dragTo = (t: VTool, from: V2, to: V2, o: Partial<PointerEvent> = {}) => { v.down(t, ev(o), from); v.move(t, ev(o), to); v.up(t); };
  const key = (t: VTool, k: string) => v.key(t, { key: k, preventDefault() {} } as KeyboardEvent);
  return { v, click, dragTo, key, doc: () => doc, sel: () => selected, select: (ids: number[]) => { selected = new Set(ids); } };
}
const wait = () => new Promise((r) => setTimeout(r, 400));   // past the double-click window

test("Pen: three clicks and a click on the first anchor make a closed corner path in the chosen colour", async () => {
  const h = harness();
  h.click("pen", at(0, 0)); await wait(); h.click("pen", at(40, 0)); await wait(); h.click("pen", at(20, 30)); await wait(); h.click("pen", at(0, 0));
  const s = h.doc().shapes[0] as ProfileShape;
  assert.equal(s.path!.outer.closed, true);
  assert.equal(s.path!.outer.anchors.length, 3);
  assert.ok(s.path!.outer.anchors.every((a) => a.kind === "corner"));
  assert.equal(s.fill, "#4089ED");
  assert.ok(!s.stroke);
});

test("Pen: click-drag makes a smooth anchor with symmetric handles; Enter leaves an open path with a stroke", async () => {
  const h = harness();
  h.click("pen", at(0, 0)); await wait();
  h.dragTo("pen", at(40, 0), at(50, 10)); await wait();
  h.key("pen", "Enter");
  const s = h.doc().shapes[0] as ProfileShape, a = s.path!.outer.anchors[1];
  assert.equal(s.path!.outer.closed, false);
  assert.equal(a.kind, "symmetric");
  assert.deepEqual(a.out!.map(Math.round), [10, 10]);
  assert.deepEqual(a.in!.map(Math.round), [-10, -10]);
  assert.ok(s.stroke && s.stroke.fill === "#4089ED");
});

test("Pen: Alt while dragging breaks the handle (corner with only an out handle)", async () => {
  const h = harness();
  h.click("pen", at(0, 0)); await wait();
  h.dragTo("pen", at(40, 0), at(50, 10), { altKey: true }); await wait();
  h.key("pen", "Enter");
  const a = (h.doc().shapes[0] as ProfileShape).path!.outer.anchors[1];
  assert.equal(a.kind, "corner"); assert.ok(a.out && !a.in);
});

test("Curvature: the curve passes through each click; Enter finishes it open", async () => {
  const h = harness();
  for (const p of [at(0, 0), at(20, 20), at(40, 0), at(60, 20)]) { h.click("curvature", p); await wait(); }
  h.key("curvature", "Enter");
  const r = (h.doc().shapes[0] as ProfileShape).path!.outer;
  assert.equal(r.anchors.length, 4);
  assert.deepEqual(r.anchors[1].p.map(Math.round), [20, 20]);
  assert.ok(curvedSegments(r) >= 2);
});

test("Add / Delete / Anchor Point on a selected path, and Direct Selection drags an anchor", async () => {
  const h = harness();
  h.click("pen", at(0, 0)); await wait(); h.click("pen", at(40, 0)); await wait(); h.click("pen", at(40, 40)); await wait(); h.click("pen", at(0, 40)); await wait(); h.click("pen", at(0, 0));
  const id = h.doc().shapes[0].id; h.select([id]);
  const ring = () => (h.doc().shapes[0] as ProfileShape).path!.outer;
  await wait(); h.click("anchoradd", at(20, 0));
  assert.equal(ring().anchors.length, 5, "an anchor added on the bottom edge");
  await wait(); h.click("anchordel", at(20, 0));
  assert.equal(ring().anchors.length, 4, "and deleted again");
  await wait(); h.click("anchorconvert", at(40, 40));
  assert.equal(ring().anchors[2].kind, "symmetric", "Shift+C click: corner → smooth");
  await wait(); h.dragTo("direct", at(0, 40), at(-10, 50));
  assert.deepEqual(ring().anchors[3].p.map(Math.round), [-10, 50]);
});

test("an old rectangle with rounded corners becomes a path without changing its outline", () => {
  const s: ProfileShape = { id: 1, kind: "profile", profile: { outer: [[0, 0], [40, 0], [40, 30], [0, 30]], holes: [] }, plane: drawingPlane("front"), thickness: 0, radius: 6 };
  const p = withPath(s);
  assert.equal(p.path!.outer.anchors.length, 8, "each rounded corner = two anchors");
  const xs = flatten(p.path!.outer).map((q) => q[0]), ys = flatten(p.path!.outer).map((q) => q[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map(Math.round), [0, 40, 0, 30]);
});

test("Cmd+Z while drawing with the Pen takes back the last point (not the doc); Shift+Cmd+Z puts it back", async () => {
  const h = harness();
  const cmdZ = (shift = false) => h.v.key("pen", { key: shift ? "Z" : "z", metaKey: true, shiftKey: shift, preventDefault() {} } as KeyboardEvent);
  h.click("pen", at(0, 0)); await wait(); h.click("pen", at(40, 0)); await wait(); h.click("pen", at(20, 30)); await wait();
  assert.equal(cmdZ(), true);                                  // handled by the pen, so the doc's undo does not run
  h.key("pen", "Enter");
  assert.equal((h.doc().shapes[0] as ProfileShape).path!.outer.anchors.length, 2);

  h.click("pen", at(0, 50)); await wait(); h.click("pen", at(40, 50)); await wait(); h.click("pen", at(20, 80)); await wait();
  cmdZ(); cmdZ(); cmdZ(true);
  h.key("pen", "Enter");
  const anchors = (h.doc().shapes[1] as ProfileShape).path!.outer.anchors;
  assert.equal(anchors.length, 2);
  assert.deepEqual(anchors[1].p.map(Math.round), [40, 50]);
});

test("Cmd+Z when no path is being drawn is left to the doc's undo", () => {
  const h = harness();
  assert.equal(h.v.key("pen", { key: "z", metaKey: true, shiftKey: false, preventDefault() {} } as KeyboardEvent), false);
});

// going back to the first point closed the path at once, with no chance to pull a handle for the curve.
test("Pen: pressing the first anchor does not close yet; dragging there curves the closing line, releasing closes", async () => {
  const h = harness(), ev = { altKey: false, shiftKey: false } as PointerEvent;
  h.click("pen", at(0, 0)); await wait(); h.dragTo("pen", at(-30, -40), at(-30, -60)); await wait(); h.click("pen", at(20, -70)); await wait();
  h.v.down("pen", ev, at(0, 0));
  assert.equal(h.doc().shapes.length, 0);                                       // pressed: still drawing
  h.v.move("pen", ev, at(-10, 20));
  h.v.up("pen");
  const r = (h.doc().shapes[0] as ProfileShape).path!.outer, a = r.anchors[0];
  assert.equal(r.closed, true); assert.equal(r.anchors.length, 3);
  assert.deepEqual(a.in!.map(Math.round), [10, -20]);                           // opposite the drag
  assert.ok(!a.out);                                                            // the line already drawn from it did not move
});

test("Pen: closing on a smooth first anchor turns both handles; with Alt only the closing side", async () => {
  for (const altKey of [false, true]) {
    const h = harness();
    h.dragTo("pen", at(0, 0), at(10, 0)); await wait(); h.click("pen", at(40, 30)); await wait(); h.click("pen", at(0, 60)); await wait();
    h.dragTo("pen", at(0, 0), at(0, -20), { altKey });
    const a = (h.doc().shapes[0] as ProfileShape).path!.outer.anchors[0];
    assert.deepEqual(a.in!.map((x) => Math.round(x) + 0), [0, 20]);
    assert.deepEqual(a.out!.map((x) => Math.round(x) + 0), altKey ? [10, 0] : [0, -20]);
  }
});

test("Pen: two points close around a curve; two straight ones keep the path being drawn", async () => {
  const { checkDoc } = await import("../editor/doc-check");
  const h = harness();
  h.click("pen", at(0, 0)); await wait(); h.click("pen", at(40, 0)); await wait(); h.click("pen", at(0, 0)); await wait();
  assert.equal(h.doc().shapes.length, 0); assert.ok(h.v.busy());                // nothing lost
  h.dragTo("pen", at(0, 0), at(-20, 30));
  const s = h.doc().shapes[0] as ProfileShape;
  assert.equal(s.path!.outer.closed, true); assert.ok(s.profile.outer.length > 4);
  assert.deepEqual(checkDoc(h.doc()), []);
});

test("Pen: Esc while closing leaves the open path with the first anchor as it was", async () => {
  const h = harness(), ev = { altKey: false, shiftKey: false } as PointerEvent;
  h.click("pen", at(0, 0)); await wait(); h.click("pen", at(40, 0)); await wait(); h.click("pen", at(20, 30)); await wait();
  h.v.down("pen", ev, at(0, 0)); h.v.move("pen", ev, at(-20, 20)); h.key("pen", "Escape");
  const r = (h.doc().shapes[0] as ProfileShape).path!.outer;
  assert.equal(r.closed, false); assert.ok(!r.anchors[0].in);
});

// with the Pen, Option on a point of a drawn path could not change its curve; as in Illustrator.
async function triangle() {
  const h = harness();
  h.click("pen", at(0, 0)); await wait(); h.click("pen", at(40, 0)); await wait(); h.click("pen", at(20, 30)); await wait(); h.click("pen", at(0, 0)); await wait();
  return { ...h, ring: () => (h.doc().shapes[0] as ProfileShape).path!.outer };
}
const ALT = { altKey: true }, rd = (v?: V2) => v?.map((x) => Math.round(x) + 0);

test("Pen + Alt on a drawn path: drag a point pulls handles out, no point is lost; click makes it a corner again", async () => {
  const h = await triangle();
  h.dragTo("pen", at(40, 0), at(50, 12), ALT); await wait();
  assert.equal(h.ring().anchors.length, 3); assert.equal(h.doc().shapes.length, 1);
  assert.deepEqual([rd(h.ring().anchors[1].in), rd(h.ring().anchors[1].out)], [[-10, -12], [10, 12]]);
  h.click("pen", at(40, 0), ALT);
  assert.ok(!h.ring().anchors[1].in && !h.ring().anchors[1].out);
});

test("Pen + Alt on a handle moves that side alone, and keeps doing so when Alt is let go mid-drag", async () => {
  const h = await triangle();
  h.dragTo("pen", at(40, 0), at(50, 12), ALT); await wait();
  h.v.down("pen", { altKey: true, shiftKey: false } as PointerEvent, at(50, 12));
  h.v.move("pen", { altKey: false, shiftKey: false } as PointerEvent, at(60, -5)); h.v.up("pen");
  assert.deepEqual([rd(h.ring().anchors[1].in), rd(h.ring().anchors[1].out)], [[-10, -12], [20, -5]]);
});

test("Pen + Alt on a straight side bends it through the pointer", async () => {
  const h = await triangle();
  h.dragTo("pen", at(20, 0), at(20, -15), ALT);
  assert.equal(h.ring().anchors.length, 3);
  const low = Math.min(...flatten(h.ring()).map((q) => q[1]));
  assert.ok(Math.abs(low + 15) < 0.5, String(low));
});

test("Pen + Cmd moves a point; without keys the Pen still deletes and adds points", async () => {
  const h = await triangle();
  h.dragTo("pen", at(20, 30), at(25, 40), { metaKey: true }); await wait();
  assert.deepEqual(rd(h.ring().anchors[2].p), [25, 40]);
  h.click("pen", at(20, 0)); assert.equal(h.ring().anchors.length, 4); await wait();
  h.click("pen", at(20, 0)); assert.equal(h.ring().anchors.length, 3);
});

test("Pen while drawing: the last point clicked drops its leading handle, Alt reshapes earlier ones, Cmd ends the path", async () => {
  const h = harness();
  h.click("pen", at(0, 0)); await wait(); h.dragTo("pen", at(40, 0), at(50, 0)); await wait(); h.click("pen", at(40, 0)); await wait();
  h.click("pen", at(60, 40)); await wait();
  h.dragTo("pen", at(30, 0), at(30, 20), ALT); await wait();                    // the second point's incoming handle
  h.click("pen", at(90, 90), { metaKey: true });
  const r = (h.doc().shapes[0] as ProfileShape).path!.outer;
  assert.equal(r.closed, false); assert.equal(r.anchors.length, 3);
  assert.ok(!r.anchors[1].out); assert.deepEqual(rd(r.anchors[1].in), [-10, 20]);
});

test("Pen + Alt works on a drawn rectangle's corner: it becomes a path", () => {
  const h = harness(), pl = drawingPlane("front");
  h.doc().shapes.push({ id: 1, kind: "profile", profile: { outer: [[0, 0], [40, 0], [40, 30], [0, 30]], holes: [] }, plane: pl, thickness: 0, radius: 0 });
  h.select([1]);
  h.dragTo("pen", at(40, 30), at(50, 30), ALT);
  const s = h.doc().shapes[0] as ProfileShape;
  assert.equal(s.path!.outer.anchors.length, 4);
  assert.ok(s.path!.outer.anchors.some((a) => a.out && Math.round(a.out[0]) === 10));
});
