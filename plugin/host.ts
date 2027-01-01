/**
 * The plugin's main thread (Figma sandbox: no DOM, no network),
 * started by code.ts. The editor runs in the plugin window (ui.ts).
 * This side only:
 *  - opens the window, and hands it the document stored on the selected object (Edit in …);
 *  - turns a placed drawing (the editor's filled SVG export) into Figma layers, stores the editable document on the
 *    layer (doc-store.ts) and adds the "Edit in …" relaunch button;
 *  - replaces the object being edited in place (same parent, same position, same layer order).
 */
import { docFromExport, readDoc, withoutMetadata } from "./doc-store";
import { dress, forFigma, storedImages, storeImages } from "./figma-art";
import { drawingOf, storeDrawing } from "./parts";
import { fontList, outline } from "./fonts-sandbox";

const WINDOW = { width: 1200, height: 780 };
const MIN_WINDOW = { width: 640, height: 420 };
/** figma.clientStorage key for what the editor keeps in localStorage (saved Fill colours, folded panels). */
const UI_STORAGE_KEY = "ui-local-storage";

export type HostOptions = {
  /** The plugin's name, as people see it. */
  name: string;
  /** The window's page; `draw`: it opens on the drawing tool. */
  html: (draw: boolean) => string;
  /** The window's size on opening when it does not open on the drawing tool; none: always the large window. */
  small?: ShowUIOptions;
  /** Messages the plugin answers itself; true when it did. */
  extra?: (msg: { type: string } & Record<string, unknown>) => Promise<boolean>;
  /** The selection changed. */
  onSelection?: () => void;
};

export function runHost(options: HostOptions): void {
  const RELAUNCH = { edit: `Open this object in ${options.name} to change it` };

  type ToSandbox =
    | { type: "ready" }
    | { type: "place"; svg: string; name: string }
    | { type: "new" }
    | { type: "edit-selected" }
    | { type: "pattern-selection" }
    | { type: "resize-start"; width: number }
    | { type: "resize"; width: number; height: number; left?: boolean }
    | { type: "collapse" }
    | { type: "expand" }
    | { type: "storage-get" }
    | { type: "storage-set"; items: Record<string, string> }
    | { type: "font-list" }
    | { type: "outline"; id: number; font: string; content: string; size: number; wrap?: number };

  /** The node now being edited: Place replaces it. null: Place adds a new object. */
  let editingId: string | null = null;
  /** Set by New: the next window starts empty even when a drawing is selected. */
  let startEmpty = false;

  /** Where the window stood on the canvas when a pull on one of its edges began, its width (px), and px per canvas unit. */
  let pulling: { x: number; y: number; zoom: number; width: number } | null = null;

  /** Minimized: just the plugin's header bar (logo, name, Edit, New, expand), so it stays open and comes back at once. */
  const COLLAPSED = { width: 480, height: 40 };

  /** Space kept between the window and the canvas edges, and Figma's own title bar above the window (screen px). */
  const EDGE = 12, TITLE_BAR = 41;

  /**
   * As large as the canvas on screen: Figma gives plugins only a floating window, so it is sized to the
   * visible canvas (viewport bounds × zoom = screen px) and placed over it; the fixed size when the viewport is unknown.
   */
  function bigWindow(): ShowUIOptions {
    const b = figma.viewport.bounds, z = figma.viewport.zoom;
    if (!(z > 0) || !(b.width > 0)) return WINDOW;
    const width = Math.max(MIN_WINDOW.width, Math.round(b.width * z) - 2 * EDGE);
    const height = Math.max(MIN_WINDOW.height, Math.round(b.height * z) - 2 * EDGE - TITLE_BAR);
    return { width, height, position: { x: b.x + EDGE / z, y: b.y + EDGE / z }   // where the title bar starts (seen in Figma)
    };
  }

  /** The window at a new size, never under the least one; pulled by its left edge, it moves so that its right one stays. */
  function resizeWindow(width: number, height: number, left: boolean): void {
    const w = Math.max(MIN_WINDOW.width, Math.round(width)), h = Math.max(MIN_WINDOW.height, Math.round(height));
    figma.ui.resize(w, h);
    if (left && pulling) figma.ui.reposition(pulling.x + (pulling.width - w) / pulling.zoom, pulling.y);
  }

  function openWindow(draw: boolean): void {
    figma.showUI(options.html(draw), { ...(draw || !options.small ? bigWindow() : options.small), title: options.name });
  }

  /** The drawing the selection belongs to (parts.ts): a placed frame, any layer in it, or an object taken out of one. */
  function selectedDrawing(): SceneNode | null {
    const found = new Set(figma.currentPage.selection.map((n) => drawingOf(n)));
    return found.size === 1 ? [...found][0] : null;
  }

  /** The drawing without its frame, where an object without one was: its one object, or a group of them. */
  function withoutFrame(frame: FrameNode, parent: BaseNode & ChildrenMixin, index: number): SceneNode {
    const kids = [...frame.children];
    if (kids.length === 1) parent.insertChild(index, kids[0]);
    const node = kids.length === 1 ? kids[0] : figma.group(kids, parent, index);
    if (!frame.removed) frame.remove();
    return node;
  }

  async function sendSelectionDoc(): Promise<void> {
    const node = selectedDrawing();
    if (!node) { editingId = null; figma.ui.postMessage({ type: "new" }); return; }
    editingId = node.id;
    const open = { type: "open", doc: readDoc(node), name: node.name };
    figma.ui.postMessage({ ...open, images: await storedImages(node) });
  }

  /** What is selected, as an SVG, for a pattern of the user's own: one layer, whose box is one repeat. */
  async function sendPattern(): Promise<void> {
    const sel = figma.currentPage.selection, node = sel[0];
    const none = (why: string) => figma.ui.postMessage({ type: "pattern-none", why });
    if (sel.length !== 1) { none(sel.length ? "Select one layer in Figma for the pattern: put the shapes in a frame, which is then one repeat." : "Select a frame, a group or a shape in Figma first, then press this again."); return; }
    try { figma.ui.postMessage({ type: "pattern-art", svg: await node.exportAsync({ format: "SVG_STRING" }), name: node.name }); }
    catch (e) { none(`Figma could not hand over that layer: ${e instanceof Error ? e.message : String(e)}`); }
  }

  async function place(svg: string, name: string): Promise<void> {
    const doc = docFromExport(svg);
    if (!doc) { figma.notify("Nothing to place: the drawing carried no document.", { error: true }); return; }
    const art = forFigma(withoutMetadata(svg));
    let frame: FrameNode, images: Record<string, string> = {};
    try { frame = figma.createNodeFromSvg(art.svg); }
    catch (e) { figma.notify(`Figma could not read the drawing: ${e instanceof Error ? e.message : String(e)}`, { error: true }); return; }
    name = name || "Drawing";
    frame.name = name;
    frame.fills = [];
    frame.clipsContent = false;
    try { images = dress(frame, art); }
    catch (e) { figma.notify(`Figma could not take a picture or a mask: ${e instanceof Error ? e.message : String(e)}`, { error: true }); }

    const old = editingId ? await figma.getNodeByIdAsync(editingId) : null;
    const replaced = !!old && !old.removed && "parent" in old && !!old.parent && "x" in old;
    let placed: SceneNode = frame, layers: readonly SceneNode[] = [...frame.children];
    if (replaced) {
      const target = old as SceneNode;
      const parent = target.parent as BaseNode & ChildrenMixin;
      const index = parent.children.indexOf(target);
      if (target.type === "FRAME") parent.insertChild(index, frame);
      else if (layers.length) { placed = withoutFrame(frame, parent, index); placed.name = name; }
      placed.x = target.x; placed.y = target.y;
      target.remove();
    } else {
      figma.currentPage.appendChild(frame);
      const c = figma.viewport.center;
      frame.x = Math.round(c.x - frame.width / 2); frame.y = Math.round(c.y - frame.height / 2);
    }
    storeDrawing(placed, layers, svg, doc, `${Date.now()}-${Math.random()}`, (n) => (n as SceneNode).setRelaunchData(RELAUNCH));
    for (const n of new Set([placed, ...layers])) if (!n.removed) storeImages(n, images);
    placed.setRelaunchData(RELAUNCH);
    editingId = placed.id;
    figma.currentPage.selection = [placed];
    if (!replaced) figma.viewport.scrollAndZoomIntoView([placed]);
    // a step of its own: without this one Cmd+Z takes back everything the open plugin ever placed
    figma.commitUndo();
    figma.ui.postMessage({ type: "placed", name, replaced });
    figma.notify(replaced ? `Updated “${name}”` : `Placed “${name}”`);
  }

  figma.ui.onmessage = async (msg: ToSandbox) => {
    if (await options.extra?.(msg)) return;
    switch (msg.type) {
      case "ready":
        if (startEmpty) { startEmpty = false; editingId = null; figma.ui.postMessage({ type: "new" }); }
        else await sendSelectionDoc();
        sendSelection();
        break;
      case "pattern-selection": await sendPattern(); break;
      case "edit-selected": await sendSelectionDoc(); break;
      case "collapse": figma.ui.resize(COLLAPSED.width, COLLAPSED.height); break;
      case "expand": {
        const o = bigWindow();
        figma.ui.resize(o.width ?? WINDOW.width, o.height ?? WINDOW.height);
        if (o.position) figma.ui.reposition(o.position.x, o.position.y);
        break;
      }
      case "storage-get": {
        let items: unknown = {};
        try { items = (await figma.clientStorage.getAsync(UI_STORAGE_KEY)) ?? {}; } catch { items = {}; }
        figma.ui.postMessage({ type: "storage", items });
        break;
      }
      case "storage-set":
        try { await figma.clientStorage.setAsync(UI_STORAGE_KEY, msg.items); }
        catch (e) { figma.notify(`Could not keep the builder's settings: ${e instanceof Error ? e.message : String(e)}`, { error: true }); }
        break;
      case "place": await place(msg.svg, msg.name); break;
      case "font-list": figma.ui.postMessage({ type: "font-list", fonts: await fontList() }); break;
      case "outline": figma.ui.postMessage({ type: "outline", id: msg.id, ...(await outline(msg.font, msg.content, msg.size, msg.wrap)) }); break;
      case "new": editingId = null; startEmpty = true; openWindow(true); break;    // a fresh window: an empty drawing
      case "resize":
        resizeWindow(msg.width, msg.height, !!msg.left);
        break;
      case "resize-start": {
        const { x, y } = figma.ui.getPosition().canvasSpace;
        pulling = { x, y, zoom: figma.viewport.zoom || 1, width: msg.width };
        break;
      }
    }
  };

  /** Tells the window which drawing is selected (if any), so it can offer to edit it. */
  function sendSelection(): void {
    const node = selectedDrawing();
    figma.ui.postMessage({ type: "selection", name: node ? node.name : null, editing: !!node && node.id === editingId });
  }
  figma.on("selectionchange", () => { sendSelection(); options.onSelection?.(); });

  openWindow(!options.small || figma.command === "edit");
}
