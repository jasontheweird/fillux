import type { Camera } from "../src/core/iso";
import type { V2 } from "../src/model/geom";
import type { StageView } from "../src/scene/mesh-scene";
import type { ViewName } from "./model";
import type { Facing } from "./view-gizmo";

/**
 * The camera: what a viewer of the web figure sees, in its 400 x 320 stage. The camera button (or Tab
 * held) turns the canvas to the Iso view, fits that stage on screen and darkens what lies outside it. The frame is the
 * figure's own: by default it holds the figure and every place it moves through (rig.ts frameOf); while looking
 * through the camera, the wheel zooms the frame in or out about the pointer, a drag moves it, and a double-click fits
 * it to the figure again. A frame set so is kept in the document (Doc.frame) and used by the preview and every export.
 */
export const STAGE: V2 = [400, 320];
const ZOOM_STEP = 0.0015, MIN_S = 0.01, MAX_S = 100, WHEEL_UNDO_MS = 400;

/** The stage's corners on the editor's screen (both cameras look the same way; they differ in scale and offset). */
export function stageOnScreen(stage: Camera, screen: Camera): V2[] {
  const at = ([x, y]: V2): V2 => [screen.ox + (screen.S * (x - stage.ox)) / stage.S, screen.oy + (screen.S * (y - stage.oy)) / stage.S];
  return [at([0, 0]), at([STAGE[0], 0]), at(STAGE), at([0, STAGE[1]])];
}
/** A screen point as a point of the stage. */
const toStage = (stage: Camera, screen: Camera, [x, y]: V2): V2 => [stage.ox + ((x - screen.ox) * stage.S) / screen.S, stage.oy + ((y - screen.oy) * stage.S) / screen.S];

/** The zoom and pan that put the stage in the middle of the screen, filling `share` of it. */
export function fitStage(stage: Camera, size: V2, share = 0.8): { zoom: number; pan: V2 } {
  const zoom = Math.max(0.2, stage.S * Math.min((size[0] * share) / STAGE[0], (size[1] * share) / STAGE[1]));   // the editor's least zoom
  // the world point at the stage's middle lands on the screen's middle: screen = mid + pan + zoom * u, stage = o + S * u
  const u: V2 = [(STAGE[0] / 2 - stage.ox) / stage.S, (STAGE[1] / 2 - stage.oy) / stage.S];
  return { zoom, pan: [-zoom * u[0], -zoom * u[1]] };
}
/** The frame zoomed by k about a stage point (that point stays where it is in the stage). */
export function zoomFrame(v: StageView, k: number, at: V2): StageView {
  const S = Math.max(MIN_S, Math.min(MAX_S, v.S * k)), r = S / v.S;
  return { S, ox: at[0] - (at[0] - v.ox) * r, oy: at[1] - (at[1] - v.oy) * r };
}

/** The view the editor is in (what the camera button leaves and goes back to). */
export type Look = { view: ViewName; orbit: Facing | null; zoom: number; pan: V2 };
export type CameraHost = {
  look: () => Look;
  setLook: (l: Look) => void;
  size: () => V2;
  render: () => void;
  /** The figure's stage camera now (its frame), and the editor's screen camera. */
  stage: () => Camera;
  screen: () => Camera;
  /** The frame set by hand (null: fit to the figure again), one undo step when `undo`. */
  setFrame: (v: StageView | null, undo: boolean) => void;
  say: (m: string) => void;
};
type El = (tag: "path", attrs: Record<string, string | number>) => Element;

/** The camera button and Tab held: on, the canvas looks through the web figure's camera; off (or any change of view), back as it was. */
export function cameraMode(host: CameraHost, canvas: SVGSVGElement) {
  const button = document.getElementById("camera") as HTMLButtonElement;
  let before: Look | null = null;
  const show = () => { button.setAttribute("aria-pressed", String(before !== null)); document.body.classList.toggle("camera", before !== null); };
  const fit = () => host.setLook({ view: "iso", orbit: null, ...fitStage(host.stage(), host.size()) });
  const on = () => {
    before = host.look();
    fit(); show(); host.render();
    host.say("Camera: scroll to zoom the frame, drag to move it, double-click to fit it to the figure");
  };
  const off = (restore = true) => {
    if (!before) return;
    const was = before; before = null; show();
    if (restore) host.setLook(was);
    host.render();
  };
  button.addEventListener("click", () => (before ? off() : on()));
  // hold Tab: through the camera, the panels out of the way, while it is held; let go and it is back to editing
  // (not while typing in a field)
  const typing = (e: KeyboardEvent) => (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]") != null;
  let held = false, wasBare = false;            // Tab let go: the panels as they were (Shift+Tab may have hidden them)
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || typing(e)) return;
    e.preventDefault();
    if (e.shiftKey) return;                                   // Shift+Tab is the boxes' own (editor.ts: shrink or open them all)
    if (!e.repeat && !before) { held = true; wasBare = document.body.classList.contains("bare"); document.body.classList.add("bare"); on(); }
  });
  const letGo = () => { if (!held) return; held = false; document.body.classList.toggle("bare", wasBare); off(); };
  window.addEventListener("keyup", (e) => { if (e.key === "Tab") letGo(); });
  window.addEventListener("blur", letGo);

  // setting the frame while looking through the camera: these come before the editor's own (capture) and stop there
  const local = (e: MouseEvent): V2 => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const frameNow = (): StageView => { const c = host.stage(); return { S: c.S, ox: c.ox, oy: c.oy }; };
  const set = (v: StageView | null, undo: boolean) => { host.setFrame(v, undo); fit(); host.render(); };
  let lastWheel = 0;
  canvas.addEventListener("wheel", (e) => {
    if (!before) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const at = toStage(host.stage(), host.screen(), local(e)), now = performance.now();
    set(zoomFrame(frameNow(), Math.exp(-e.deltaY * ZOOM_STEP), at), now - lastWheel > WHEEL_UNDO_MS);
    lastWheel = now;
  }, { capture: true, passive: false });
  let grab: { from: V2; frame: StageView; first: boolean } | null = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (!before || e.button !== 0) return;
    e.stopImmediatePropagation();
    canvas.setPointerCapture(e.pointerId);
    grab = { from: local(e), frame: frameNow(), first: true };
  }, { capture: true });
  canvas.addEventListener("pointermove", (e) => {
    if (!before) return;
    e.stopImmediatePropagation();
    if (!grab || !(e.buttons & 1)) return;
    // the figure follows the pointer inside the fixed frame: the stage offset moves by the drag, in stage units
    const p = local(e), k = grab.frame.S / host.screen().S;
    set({ ...grab.frame, ox: grab.frame.ox + (p[0] - grab.from[0]) * k, oy: grab.frame.oy + (p[1] - grab.from[1]) * k }, grab.first);
    grab.first = false;
  }, { capture: true });
  const drop = (e: PointerEvent) => { if (before && grab) { grab = null; e.stopImmediatePropagation(); } };
  canvas.addEventListener("pointerup", drop, { capture: true });
  canvas.addEventListener("dblclick", (e) => { if (!before) return; e.stopImmediatePropagation(); set(null, true); host.say("Frame fitted to the figure"); }, { capture: true });

  /** Outside the stage darkened, and its edge drawn (the canvas's last layer, under the pointer's reach). */
  const shade = (screen: Camera, el: El) => {
    if (!before) return;
    const [w, h] = host.size(), q = stageOnScreen(host.stage(), screen);
    const frame = `M${q.map((p) => `${p[0]} ${p[1]}`).join("L")}Z`;
    el("path", { d: `M-10 -10H${w + 10}V${h + 10}H-10Z${frame}`, class: "camshade", "fill-rule": "evenodd" });
    el("path", { d: frame, class: "camframe" });
  };
  return { isOn: () => before !== null, off, shade };
}
