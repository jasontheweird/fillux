// Runs dist/code.js (the plugin main thread) against a fake `figma` global and checks the message flow.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { filledSvg } from "../editor/filled-svg";
import { keepImage } from "../editor/image-store";
import { makeClip } from "../editor/clips";
import { forFigma, imageTransform } from "../plugin/figma-art";
import { pulled } from "../plugin/window-edges";

type Msg = Record<string, unknown>;
function fakeFigma() {
  let nextId = 1;
  const sent: Msg[] = [], notes: string[] = [];
  const mk = (name: string) => {
    const data = new Map<string, string>();
    const n: any = { id: `1:${nextId++}`, type: "FRAME", children: [] as any[], name, x: 0, y: 0, width: 100, height: 60, removed: false, parent: null as any, fills: [{}], clipsContent: true, relaunch: null,
      getPluginData: (k: string) => data.get(k) ?? "", setPluginData: (k: string, v: string) => { if (v) data.set(k, v); else data.delete(k); },
      setRelaunchData: (d: unknown) => { n.relaunch = d; },
      remove() { Object.defineProperty(n, "name", { get() { throw new Error(`The node with id "${n.id}" does not exist`); } }); n.removed = true; const p = n.parent; p.children.splice(p.children.indexOf(n), 1); n.parent = null; },
      appendChild(c: any) { n.insertChild(n.children.length, c); },
      insertChild(i: number, c: any) { if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1); c.parent = n; n.children.splice(i, 0, c); } };
    Object.defineProperty(n, "absoluteTransform", { get: () => [[1, 0, n.x], [0, 1, n.y]] });   // drawings sit at 0, 0 here
    n.findOne = (f: (q: any) => boolean): any => { for (const c of n.children) { if (f(c)) return c; const r = c.findOne(f); if (r) return r; } return null; };
    return n;
  };
  const find = (list: any[], id: string): any => { for (const c of list) { if (c.id === id) return c; const r = find(c.children ?? [], id); if (r) return r; } return null; };
  const page: any = { children: [] as any[], selection: [] as any[],
    type: "PAGE", getPluginData: () => "",
    appendChild(c: any) { page.insertChild(page.children.length, c); },
    insertChild(i: number, c: any) { if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1); c.parent = page; page.children.splice(i, 0, c); } };
  const handlers: Record<string, () => void> = {}, images = new Map<string, Uint8Array>();
  const figma: any = {
    currentPage: page, viewport: { center: { x: 500, y: 300 }, scrollAndZoomIntoView() {} },
    showUI() { sent.push({ type: "__showUI" }); },
    ui: { onmessage: null as any, postMessage: (m: Msg) => sent.push(m), resize: (w: number, h: number) => sent.push({ type: "__resize", w, h }), getPosition: () => ({ windowSpace: { x: 0, y: 0 }, canvasSpace: { x: 100, y: 40 } }), reposition: (x: number, y: number) => sent.push({ type: "__move", x, y }) },
    notify: (m: string) => notes.push(m), commitUndo: () => sent.push({ type: "__undoStep", objects: page.children.length }),
    on: (ev: string, fn: () => void) => { handlers[ev] = fn; },
    createNodeFromSvg: (svg: string) => { if (svg.includes("metadata")) throw new Error("metadata reached Figma");
      if (svg.includes("data-shape")) throw new Error("data-shape reached Figma");
      const f = mk("svg");
      if (/<image|clip-path|clipPath/.test(svg)) throw new Error("a picture or a clip reached Figma's import");
      const [vx, vy] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? "0 0").split(" ").map(Number), stack = [f];
      for (const [tag, id, rest] of svg.matchAll(/<\/g>|<(?:g|path)(?: id="([^"]*)")?([^>]*)>/g)) {
        if (tag === "</g>") { stack.pop(); continue; }
        const n = mk(id ?? "Vector"), isPath = tag.startsWith("<path"), num = (/ d="([^"]+)"/.exec(rest)?.[1].match(/-?[\d.]+/g) ?? []).map(Number);
        n.type = isPath ? "VECTOR" : "GROUP"; n.isMask = false;
        if (isPath) { const xs = num.filter((_, i) => i % 2 === 0), ys = num.filter((_, i) => i % 2 === 1); Object.assign(n, { x: Math.min(...xs) - vx, y: Math.min(...ys) - vy, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }); }
        stack.at(-1)!.appendChild(n);
        if (!isPath) stack.push(n);
      }
      page.appendChild(f); return f; },   // Figma puts it on the page at once
    group: (kids: any[], parent: any, i: number) => { const g = mk("Group"); g.type = "GROUP"; parent.insertChild(i, g); for (const k of [...kids]) g.appendChild(k); return g; },
    getNodeByIdAsync: async (id: string) => find(page.children, id),
    createImage: (bytes: Uint8Array) => { const hash = `hash-${bytes.length}`; images.set(hash, bytes); return { hash }; },
    getImageByHash: (h: string) => (images.has(h) ? { getBytesAsync: async () => images.get(h) } : null),
    base64Decode: (t: string) => new Uint8Array(Buffer.from(t, "base64")), base64Encode: (b: Uint8Array) => Buffer.from(b).toString("base64"),
  };
  return { figma, page, sent, notes, handlers };
}
const code = readFileSync(new URL("../dist/code.js", import.meta.url), "utf8");
const exportOf = (doc: object) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">\n<metadata id="fillux-doc">${JSON.stringify(doc).replace(/"/g, "&quot;")}</metadata>\n<g id="Box"><path d="M0 0L5 5Z"/></g></svg>`;
const start = () => { const f = fakeFigma(); runInNewContext(code, { figma: f.figma, __html__: "<html></html>", console }); return f; };

test("Place adds a new object with the document stored on it and an Edit relaunch button", async () => {
  const f = start();
  await f.figma.ui.onmessage({ type: "ready" });
  assert.ok(f.sent.some((m) => m.type === "new"));
  await f.figma.ui.onmessage({ type: "place", svg: exportOf({ shapes: [{ id: 1 }], nextId: 2 }), name: "Cube" });
  assert.equal(f.page.children.length, 1);
  const node = f.page.children[0];
  assert.equal(node.name, "Cube");
  assert.equal(node.fills.length, 0);
  assert.equal(node.getPluginData("doc.n"), "1");
  assert.equal(node.getPluginData("doc.0"), JSON.stringify({ shapes: [{ id: 1 }], nextId: 2 }));
  assert.ok(node.relaunch?.edit);
  assert.equal(f.page.selection.length, 1); assert.equal(f.page.selection[0], node);
  assert.equal(JSON.stringify(f.sent.at(-1)), JSON.stringify({ type: "placed", name: "Cube", replaced: false }));
});

test("a second Place replaces the object in place: same position and layer order", async () => {
  const f = start();
  await f.figma.ui.onmessage({ type: "ready" });
  await f.figma.ui.onmessage({ type: "place", svg: exportOf({ shapes: [], nextId: 1 }), name: "A" });
  const first = f.page.children[0]; first.x = 40; first.y = 70;
  f.figma.currentPage.appendChild({ id: "9:9", name: "other", parent: null, getPluginData: () => "" });
  await f.figma.ui.onmessage({ type: "place", svg: exportOf({ shapes: [{ id: 1 }], nextId: 2 }), name: "A" });
  assert.equal(first.removed, true);
  assert.equal(f.page.children.length, 2);
  const now = f.page.children[0];
  assert.notEqual(now, first);
  assert.equal(now.x, 40); assert.equal(now.y, 70);
  assert.equal(f.sent.at(-1)?.replaced, true);
});

test("opening with a drawing selected sends its document; New then starts empty even with it selected", async () => {
  const f = start();
  await f.figma.ui.onmessage({ type: "ready" });
  await f.figma.ui.onmessage({ type: "place", svg: exportOf({ shapes: [{ id: 7 }], nextId: 8 }), name: "Gem" });
  f.sent.length = 0;
  await f.figma.ui.onmessage({ type: "ready" });            // the plugin run again with Gem selected
  const open = f.sent.find((m) => m.type === "open") as Msg;
  assert.equal(open.name, "Gem");
  assert.deepEqual(JSON.parse(String(open.doc)), { shapes: [{ id: 7 }], nextId: 8 });
  f.sent.length = 0;
  await f.figma.ui.onmessage({ type: "new" });
  await f.figma.ui.onmessage({ type: "ready" });
  assert.ok(f.sent.some((m) => m.type === "new"));
  assert.ok(!f.sent.some((m) => m.type === "open"));
  await f.figma.ui.onmessage({ type: "place", svg: exportOf({ shapes: [], nextId: 1 }), name: "Fresh" });
  assert.equal(f.page.children.length, 2, "New must add a second object, not replace Gem");
});

test("a drawing without a document is refused; resize keeps a minimum size", async () => {
  const f = start();
  await f.figma.ui.onmessage({ type: "place", svg: "<svg></svg>", name: "x" });
  assert.equal(f.page.children.length, 0);
  assert.equal(f.notes.length, 1);
  await f.figma.ui.onmessage({ type: "resize", width: 10, height: 10 });
  assert.deepEqual(f.sent.at(-1), { type: "__resize", w: 640, h: 420 });
});

test("pulled by its left edge the window moves as it grows, so its right edge stays, also at the least size", async () => {
  const f = start();
  f.figma.viewport.zoom = 0.5;                                                 // 2 canvas units to a px
  await f.figma.ui.onmessage({ type: "resize-start", width: 1000 });
  await f.figma.ui.onmessage({ type: "resize", width: 1100, height: 700, left: true });
  assert.deepEqual(f.sent.slice(-2).map((m) => ({ ...m })), [{ type: "__resize", w: 1100, h: 700 }, { type: "__move", x: -100, y: 40 }]);
  await f.figma.ui.onmessage({ type: "resize", width: 200, height: 700, left: true });
  assert.deepEqual({ ...f.sent.at(-1) }, { type: "__move", x: 820, y: 40 });
  await f.figma.ui.onmessage({ type: "resize", width: 1200, height: 800 });
  assert.equal(f.sent.at(-1)!.type, "__resize", "the right edge and the bottom never move it");
});

test("each edge pulls its own way", () => {
  const from = { width: 800, height: 600 };
  assert.deepEqual(pulled("right", from, 50, 30), { width: 850, height: 600 });
  assert.deepEqual(pulled("left", from, 50, 30), { width: 750, height: 600 });
  assert.deepEqual(pulled("bottom", from, 50, 30), { width: 800, height: 630 });
  assert.deepEqual(pulled("bottom-left", from, -50, 30), { width: 850, height: 630 });
  assert.deepEqual(pulled("bottom-right", from, 50, -30), { width: 850, height: 570 });
});

test("minimize folds the window to its bar and expand brings it back, without closing the plugin", async () => {
  const f = start();
  await f.figma.ui.onmessage({ type: "collapse" });
  assert.equal(JSON.stringify(f.sent.at(-1)), JSON.stringify({ type: "__resize", w: 480, h: 40 }));
  await f.figma.ui.onmessage({ type: "expand" });
  assert.equal(JSON.stringify(f.sent.at(-1)), JSON.stringify({ type: "__resize", w: 1200, h: 780 }));
  assert.equal(f.sent.filter((m) => m.type === "__showUI").length, 1, "the window was never opened again");
});

test("Type: Figma's font list, and a text's outlines drawn by Figma; the temporary text is gone after", async () => {
  const f = start();
  f.figma.listAvailableFontsAsync = async () => [{ fontName: { family: "Inter", style: "Regular" } }, { fontName: { family: "Inter", style: "Bold" } }];
  const loaded: string[] = [];
  f.figma.loadFontAsync = async (fn: { family: string; style: string }) => { loaded.push(`${fn.family} ${fn.style}`); };
  f.figma.createText = () => { const t: any = { removed: false, x: 0, y: 0, characters: "", parent: f.page, remove() { t.removed = true; f.page.children.splice(f.page.children.indexOf(t), 1); } }; f.page.children.push(t); return t; };
  f.figma.flatten = ([t]: any[]) => { t.remove(); const v: any = { x: 2, y: 3, vectorPaths: [{ data: `M0 0L${t.fontSize} 0L${t.fontSize} ${t.fontSize}Z` }], remove() { f.page.children.splice(f.page.children.indexOf(v), 1); } }; f.page.children.push(v); return v; };
  await f.figma.ui.onmessage({ type: "font-list" });
  assert.equal(JSON.stringify(f.sent.find((m) => m.type === "font-list")?.fonts), JSON.stringify([{ family: "Inter", style: "Regular" }, { family: "Inter", style: "Bold" }]));   // another realm: compare as text
  await f.figma.ui.onmessage({ type: "outline", id: 7, font: "Inter Bold", content: "Hi", size: 40 });
  const r = f.sent.find((m) => m.type === "outline") as Msg;
  assert.equal(r.id, 7); assert.equal(JSON.stringify(r.paths), JSON.stringify(["M0 0L40 0L40 40Z"])); assert.equal(r.dx, 2); assert.equal(r.dy, 3);
  assert.deepEqual(loaded, ["Inter Bold"]);
  assert.equal(f.page.children.length, 0);
  await f.figma.ui.onmessage({ type: "outline", id: 8, font: "Nope Regular", content: "Hi", size: 40 });
  assert.match(String((f.sent.filter((m) => m.type === "outline")[1] as Msg).error), /no font called/);
});

test("each Place is its own undo step", async () => {
  const f = start();
  for (const n of ["A", "B"]) {
    await f.figma.ui.onmessage({ type: "new" });
    await f.figma.ui.onmessage({ type: "place", svg: exportOf({ shapes: [{ id: 1 }], nextId: 2 }), name: n });
  }
  assert.equal(JSON.stringify(f.sent.filter((m) => m.type === "__undoStep").map((m) => m.objects)), "[1,2]");
});

test("the window sits inside the canvas: its title bar 12 px from the top, its foot 12 px from the bottom, at any zoom", async () => {
  for (const zoom of [1, 2]) {
    const f = fakeFigma(), opened: any[] = [];
    f.figma.viewport = { ...f.figma.viewport, zoom, bounds: { x: 100, y: 50, width: 1500 / zoom, height: 900 / zoom } };
    f.figma.showUI = (_h: string, o: any) => opened.push(o);
    runInNewContext(code, { figma: f.figma, __html__: "<html></html>", console });
    const o = opened[0];
    assert.equal((o.position.y - 50) * zoom, 12);
    assert.equal(12 + 41 + o.height, 900 - 12);
  }
});

const twoShapes = { shapes: [{ id: 1, group: 9, fill: "#111111" }, { id: 2, group: 9, on: 1, repeats: [{ mode: "x", count: 2, gap: 5 }] }], nextId: 10, groups: [{ id: 9 }], look: { depth: "iso" } };
const svgOf = (doc: object, layers: Array<[string, number]>) => `<svg>\n<metadata id="fillux-doc">${JSON.stringify(doc).replace(/"/g, "&quot;")}</metadata>\n${layers.map(([n, id]) => `<g id="${n}" data-shape="${id}"><path id="${n} top 1" d="M0 0L5 5Z"/></g>`).join("")}</svg>`;
const opened = (f: ReturnType<typeof start>) => f.sent.filter((m) => m.type === "open").at(-1) as Msg;
async function placedTwo() {
  const f = start();
  await f.figma.ui.onmessage({ type: "ready" });
  await f.figma.ui.onmessage({ type: "place", svg: svgOf(twoShapes, [["Box 1", 1], ["Box 2", 2]]), name: "Pair" });
  return { f, frame: f.page.children[0] };
}

test("any layer inside a placed drawing opens the whole drawing, and so does a copy of it", async () => {
  const { f, frame } = await placedTwo();
  for (const sel of [[frame], [frame.children[1]], [frame.children[0].children[0]], [...frame.children]]) {
    f.figma.currentPage.selection = sel;
    await f.figma.ui.onmessage({ type: "edit-selected" });
    assert.deepEqual(JSON.parse(String(opened(f).doc)), twoShapes); assert.equal(opened(f).name, "Pair");
  }
  assert.ok(frame.children[0].relaunch?.edit, "Edit shows on the object too");
});

test("an object taken out of its frame opens alone, and Update puts it back where it was without a frame", async () => {
  const { f, frame } = await placedTwo(), box = frame.children[1];
  f.page.appendChild(box); box.x = 300; box.y = 80;
  f.figma.currentPage.selection = [box.children[0]];
  f.handlers.selectionchange();
  assert.equal(f.sent.at(-1)?.name, "Box 2");
  await f.figma.ui.onmessage({ type: "edit-selected" });
  const alone = JSON.parse(String(opened(f).doc));
  assert.deepEqual(alone, { shapes: [{ id: 2 }], nextId: 10, look: { depth: "iso" } });
  await f.figma.ui.onmessage({ type: "place", svg: svgOf(alone, [["Box 2", 2]]), name: "Box 2" });
  assert.equal(box.removed, true); assert.equal(f.page.children.length, 2);
  const now = f.page.children[1];
  assert.equal(now.type, "GROUP"); assert.equal(now.x, 300); assert.equal(now.y, 80); assert.equal(now.name, "Box 2");
  // edited again with a second shape: a group of both, still editable
  await f.figma.ui.onmessage({ type: "place", svg: svgOf(twoShapes, [["Box 1", 1], ["Box 2", 2]]), name: "Box 2" });
  const both = f.page.children[1];
  assert.equal(f.page.children.length, 2); assert.equal(both.children.length, 2);
  f.figma.currentPage.selection = [both.children[0]];
  await f.figma.ui.onmessage({ type: "edit-selected" });
  assert.deepEqual(JSON.parse(String(opened(f).doc)), twoShapes);
});

test("a loose object dropped into another placed drawing keeps its own document; one in an instance is left alone", async () => {
  const { f, frame } = await placedTwo(), box = frame.children[0];
  await f.figma.ui.onmessage({ type: "new" });
  await f.figma.ui.onmessage({ type: "place", svg: svgOf({ shapes: [{ id: 5 }], nextId: 6 }, [["Ball", 5]]), name: "Other" });
  const other = f.page.children[1]; other.appendChild(box);
  f.figma.currentPage.selection = [box]; f.handlers.selectionchange();
  assert.equal(f.sent.at(-1)?.name, "Box 1");
  f.figma.currentPage.selection = [other, box]; f.handlers.selectionchange();
  assert.equal(f.sent.at(-1)?.name, null);
  const inst = { type: "INSTANCE", name: "I", parent: f.page, getPluginData: () => "", children: [] as any[] };
  other.parent = inst; f.figma.currentPage.selection = [other]; f.handlers.selectionchange();
  assert.equal(f.sent.at(-1)?.name, null);
});

const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 1, 2, 3, 4]).toString("base64")}`;
const flat = { plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, thickness: 0, radius: 0, kind: "profile" }, rect = (w: number, h: number) => ({ outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] });
const photo: any = { ...flat, id: 1, name: "Photo", fill: "#D9D9D9", image: { id: "im-a", w: 400, h: 200, axes: [1, -1] }, profile: rect(100, 50) };
const hole: any = { ...flat, id: 2, name: "Window", fill: "#FF6D00", profile: rect(20, 20), plane: { ...flat.plane, o: [10, 10, 0] } };

test("a picture goes to Figma as an image fill laid as drawn, and comes back with its pixels when edited", async () => {
  keepImage("im-a", PNG);
  const f = start(), doc: any = { shapes: [photo], nextId: 3 };
  await f.figma.ui.onmessage({ type: "ready" });
  await f.figma.ui.onmessage({ type: "place", svg: filledSvg(doc, "t", { az: 0, k: 1 }), name: "Pic" });
  const frame = f.page.children[0], path = frame.findOne((n: any) => n.name === "Photo image 1");
  assert.ok(path, "the layer has its own name again");
  const [fill] = path.fills;
  assert.equal(fill.type, "IMAGE"); assert.equal(fill.scaleMode, "CROP"); assert.equal(fill.imageHash, "hash-6");
  fill.imageTransform.flat().forEach((v: number, i: number) => assert.ok(Math.abs(v - [1, 0, 0, 0, 1, 0][i]) < 1e-3, JSON.stringify(fill.imageTransform)));
  for (const sel of [frame, path]) {
    f.figma.currentPage.selection = [sel]; await f.figma.ui.onmessage({ type: "edit-selected" });
    const m = f.sent.filter((q) => q.type === "open").at(-1) as any;
    assert.equal(m.images["im-a"], PNG); assert.deepEqual(JSON.parse(m.doc), doc); assert.ok(!m.doc.includes("base64"));
  }
});

test("a clipping mask goes to Figma as a mask at the bottom of its group; taken out of the frame it still edits whole", async () => {
  keepImage("im-a", PNG);
  const doc = makeClip({ shapes: [photo, hole], nextId: 3 }, new Set([1, 2])) as any, f = start();
  await f.figma.ui.onmessage({ type: "ready" });
  await f.figma.ui.onmessage({ type: "place", svg: filledSvg(doc, "t", { az: 0, k: 1 }), name: "Masked" });
  const frame = f.page.children[0], group = frame.children[0];
  assert.equal(group.name, "Clip Group"); assert.equal(frame.children.length, 1);
  assert.deepEqual(group.children.map((n: any) => [n.name, n.isMask]), [["Window", true], ["Photo", false]]);
  assert.ok(Math.abs(group.children[0].width - 80) < 0.1);
  f.page.appendChild(group); f.figma.currentPage.selection = [group]; await f.figma.ui.onmessage({ type: "edit-selected" });
  const m = f.sent.filter((q) => q.type === "open").at(-1) as any, own = JSON.parse(m.doc);
  assert.deepEqual(own.shapes.map((q: any) => q.id), [1, 2]); assert.equal(own.groups[0].clip, 2); assert.equal(m.images["im-a"], PNG);
});

test("a picture leaning in Iso: its corners land on the picture's corners", () => {
  keepImage("im-a", PNG);
  const art = forFigma(filledSvg({ shapes: [photo], nextId: 3 } as any, "t")), { m } = art.images[0];
  const d = / d="([^"]+)"/.exec(art.svg)![1].match(/-?[\d.]+/g)!.map(Number), xs = d.filter((_, i) => i % 2 === 0), ys = d.filter((_, i) => i % 2 === 1), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  const T = imageTransform(m, x, y, w, h), uv = xs.map((px, i) => { const u = (px - x) / w, v = (ys[i] - y) / h; return [0, 1].map((r) => Math.round(T[r][0] * u + T[r][1] * v + T[r][2])).join(","); });
  assert.deepEqual([...uv].sort(), ["0,0", "0,1", "1,0", "1,1"]);
});

// a masked picture whose mask has thickness, as a coin.
test("a solid mask arrives as its solid, and the artwork masked on its lid", async () => {
  const id = "im-coin", pl = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, sq = (n: number) => ({ outer: [[0, 0], [n, 0], [n, n], [0, n]], holes: [] });
  keepImage(id, "data:image/png;base64,iVBORw0KGgo=");
  const flat = makeClip({ shapes: [{ id: 1, kind: "profile", name: "Pic", radius: 0, thickness: 0, plane: { ...pl, o: [0, 0, 10] }, profile: sq(40), image: { id, w: 4, h: 4 } }, { id: 2, kind: "profile", name: "Coin", radius: 0, thickness: 0, fill: "#FF6D00", plane: pl, profile: sq(30) }], nextId: 9 } as any, new Set([1, 2])) as any;
  const doc = { ...flat, shapes: flat.shapes.map((s: any) => (s.id === 2 ? { ...s, thickness: 10 } : s)) }, svg = filledSvg(doc, "t", { az: 45, k: Math.tan(Math.PI / 6) }), art = forFigma(svg);
  assert.ok(!/data-group|data-mask|clip-path|<image/.test(art.svg)); assert.deepEqual([art.masks.length, art.images.length], [1, 1]);
  const f = start();
  await f.figma.ui.onmessage({ type: "ready" });
  await f.figma.ui.onmessage({ type: "place", svg, name: "Coin" });
  const [group] = f.page.children[0].children, [solid, masked] = group.children;
  assert.deepEqual([group.name, solid.name, masked.name], ["Clip Group", "Coin", "Artwork"]);
  assert.equal(masked.children[0].isMask, true);
  assert.equal(masked.children[1].children[0].fills[0].type, "IMAGE");
  assert.equal(f.notes.filter((n) => /could not/.test(n)).length, 0);
});

test("a pattern from the selection: one layer goes over as an SVG, none or several get a word on what to do", async () => {
  const f = start(), layer = { id: "9:1", name: "Leaves", parent: null, getPluginData: () => "", exportAsync: async (o: { format: string }) => `<svg>${o.format}</svg>` };
  await f.figma.ui.onmessage({ type: "pattern-selection" });
  assert.equal(f.sent.at(-1)!.type, "pattern-none");
  f.page.selection = [layer, layer];
  await f.figma.ui.onmessage({ type: "pattern-selection" });
  assert.match(String(f.sent.at(-1)!.why), /one layer/);
  f.page.selection = [layer];
  await f.figma.ui.onmessage({ type: "pattern-selection" });
  assert.deepEqual({ ...f.sent.at(-1) }, { type: "pattern-art", svg: "<svg>SVG_STRING</svg>", name: "Leaves" });
});
