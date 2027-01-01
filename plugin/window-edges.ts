import type { ToSandbox } from "./bridge";

type Send = (m: ToSandbox) => void;

/**
 * Resizing the plugin window: Figma gives a plugin window no edges to pull, so strips along the left,
 * right and bottom of the page do it, and the two bottom corners both ways at once. (Above the page is Figma's own title
 * bar, which moves the window.) The pointer is followed on the screen, not in the page: the page itself moves and grows
 * while it is pulled. At most one size goes to Figma for each frame shown, so the window keeps up with a quick hand.
 */
export type Edge = "left" | "right" | "bottom" | "bottom-left" | "bottom-right";
export type Size = { width: number; height: number };
const EDGES: readonly Edge[] = ["left", "right", "bottom", "bottom-left", "bottom-right"];

/** The window's size once `edge` has been pulled by (dx, dy) from `from`. */
export function pulled(edge: Edge, from: Size, dx: number, dy: number): Size {
  return {
    width: from.width + (edge.endsWith("right") ? dx : edge.endsWith("left") ? -dx : 0),
    height: from.height + (edge.startsWith("bottom") ? dy : 0),
  };
}

export function windowEdges(toSandbox: Send): void {
  for (const edge of EDGES) {
    const strip = document.createElement("div");
    strip.className = `figmaedge ${edge}`;
    strip.addEventListener("pointerdown", (e) => pull(strip, edge, e, toSandbox));
    document.body.appendChild(strip);
  }
}

function pull(strip: HTMLElement, edge: Edge, e: PointerEvent, toSandbox: Send): void {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();                                     // no text selection, nothing drawn under it
  strip.setPointerCapture(e.pointerId);                                        // the strip keeps the pointer when it outruns the window
  const from: Size = { width: window.innerWidth, height: window.innerHeight }, x = e.screenX, y = e.screenY, left = edge.endsWith("left");
  let want: Size = from, frame = 0;
  toSandbox({ type: "resize-start", width: from.width });
  const send = () => { frame = 0; toSandbox({ type: "resize", ...want, ...(left ? { left } : {}) }); };
  const move = (ev: PointerEvent) => { want = pulled(edge, from, ev.screenX - x, ev.screenY - y); frame ||= requestAnimationFrame(send); };
  const end = () => {
    strip.removeEventListener("pointermove", move); strip.removeEventListener("lostpointercapture", end);
    document.body.classList.remove("resizing");
    if (frame) { cancelAnimationFrame(frame); send(); }                        // the last place the pointer was
  };
  document.body.classList.add("resizing");
  strip.addEventListener("pointermove", move);
  strip.addEventListener("lostpointercapture", end);                           // let go, or taken away
}
