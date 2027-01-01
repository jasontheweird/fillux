import { colourAt } from "../src/scene/gradient";
import { cssToHex, hexToRgb, hsbToRgb, parseHex, rgbToHex, rgbToHsb, type Hsb } from "./color-math";

/**
 * The Fill box's colour picker, after Illustrator's Color Picker: a saturation × brightness square
 * with a hue strip beside it, the colour as Hex, HSB and RGB fields, and an eyedropper that takes the colour of a face
 * on the canvas. Markup: index.html `#fillpick`. It behaves like the colour input it replaces: `value` (#RRGGBB),
 * "input" while a colour is being chosen (dragging, live), "change" once it is chosen (one undo step).
 */
export type ColorPicker = EventTarget & { value: string; eyedropper: () => void };
export type PickerHost = { canvas: Element; say: (m: string) => void };

const pct = (v: number) => `${Math.round(v * 100) / 100}%`;

export function colorPicker(root: HTMLElement, host: PickerHost, initial = "#FF6D00"): ColorPicker {
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const sv = q<HTMLElement>(".cp-sv"), svKnob = q<HTMLElement>(".cp-knob");
  const hue = q<HTMLElement>(".cp-hue"), hueKnob = q<HTMLElement>(".cp-hknob");
  const now = q<HTMLElement>(".cp-now"), hexIn = q<HTMLInputElement>(".cp-hex"), drop = q<HTMLButtonElement>(".cp-drop");
  const field = (ch: string) => q<HTMLInputElement>(`input[data-ch="${ch}"]`);
  const hsbIn = { h: field("h"), s: field("s"), b: field("b") }, rgbIn = { r: field("r"), g: field("g"), bl: field("bl") };

  const events = new EventTarget();
  let hsb: Hsb = rgbToHsb(hexToRgb(initial) ?? { r: 255, g: 109, b: 0 });
  let hex = rgbToHex(hsbToRgb(hsb));

  function show() {
    const pure = rgbToHex(hsbToRgb({ h: hsb.h, s: 100, b: 100 }));
    sv.style.backgroundColor = pure;
    svKnob.style.left = pct(hsb.s); svKnob.style.top = pct(100 - hsb.b);
    hueKnob.style.top = pct((hsb.h / 360) * 100);
    now.style.background = hex;
    if (document.activeElement !== hexIn) hexIn.value = hex.slice(1);
    const rgb = hsbToRgb(hsb);
    const put = (el: HTMLInputElement, v: number) => { if (document.activeElement !== el) el.value = String(Math.round(v)); };
    put(hsbIn.h, hsb.h); put(hsbIn.s, hsb.s); put(hsbIn.b, hsb.b);
    put(rgbIn.r, rgb.r); put(rgbIn.g, rgb.g); put(rgbIn.bl, rgb.b);
  }
  const emit = (type: "input" | "change") => events.dispatchEvent(new Event(type));
  function setHsb(next: Hsb, type?: "input" | "change") {
    hsb = next; hex = rgbToHex(hsbToRgb(hsb)); show();
    if (type) emit(type);
  }
  function setHex(h: string, type?: "input" | "change") {
    const rgb = hexToRgb(h);
    if (!rgb) return;
    setHsb(rgbToHsb(rgb, hsb.h), type);
  }

  /** Dragging in the square or along the strip: the colour follows live, one "change" when let go. */
  function dragOn(el: HTMLElement, at: (fx: number, fy: number) => Hsb) {
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      setHsb(at(fx, fy), "input");
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      move(e);
      const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); emit("change"); };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    });
  }
  dragOn(sv, (fx, fy) => ({ h: hsb.h, s: fx * 100, b: (1 - fy) * 100 }));
  dragOn(hue, (_fx, fy) => ({ ...hsb, h: Math.min(359.99, fy * 360) }));

  // typed values: applied when the field is left or Enter is pressed (one undo step each)
  const commit = (fn: () => void) => () => { fn(); emit("input"); emit("change"); };
  hexIn.addEventListener("change", commit(() => { const h = parseHex(hexIn.value); if (h) setHex(h); else show(); }));
  for (const el of Object.values(hsbIn)) el.addEventListener("change", commit(() =>
    setHsb({ h: Number(hsbIn.h.value), s: Number(hsbIn.s.value), b: Number(hsbIn.b.value) })));
  for (const el of Object.values(rgbIn)) el.addEventListener("change", commit(() =>
    setHex(rgbToHex({ r: Number(rgbIn.r.value), g: Number(rgbIn.g.value), b: Number(rgbIn.bl.value) }))));
  for (const el of [hexIn, ...Object.values(hsbIn), ...Object.values(rgbIn)])
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") el.blur(); });

  // the eyedropper: the next click on a filled face takes its colour; Esc or the button again cancels
  let dropping = false;
  function setDropping(on: boolean) {
    dropping = on;
    drop.setAttribute("aria-pressed", String(on));
    document.body.classList.toggle("eyedropping", on);
    if (on) host.say("Eyedropper: click a coloured face on the canvas (Esc cancels).");
  }
  drop.addEventListener("click", () => setDropping(!dropping));
  /** On a gradient face: the colour right under the pointer. */
  function gradientAt(face: Element, e: PointerEvent): string | null {
    const id = face.getAttribute("fill")?.match(/^url\(#(.+)\)$/)?.[1], g = id ? host.canvas.querySelector(`#${CSS.escape(id)}`) : null;
    if (!g) return null;
    const r = host.canvas.getBoundingClientRect(), at = (k: string) => Number(g.getAttribute(k)), x = at("x1"), y = at("y1"), dx = at("x2") - x, dy = at("y2") - y;
    const stops = Array.from(g.querySelectorAll("stop")).map((s) => ({ at: Number(s.getAttribute("offset")), color: s.getAttribute("stop-color") ?? "#000000" }));
    return stops.length ? colourAt({ angle: 0, stops }, ((e.clientX - r.left - x) * dx + (e.clientY - r.top - y) * dy) / (dx * dx + dy * dy || 1)) : null;
  }
  const faceAt = (x: number, y: number) => document.elementsFromPoint(x, y).find((el) => el.classList.contains("face-fill"));
  host.canvas.addEventListener("pointerdown", (e) => {
    if (!dropping) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const pe = e as PointerEvent, face = faceAt(pe.clientX, pe.clientY);
    const got = face && (gradientAt(face, pe) ?? cssToHex(face.getAttribute("fill") ?? getComputedStyle(face).fill));
    setDropping(false);
    if (!got) { host.say("No coloured face there: the eyedropper takes a face's colour."); return; }
    setHex(got, "input"); emit("change");
    host.say(`Took ${got}.`);
  }, true);
  host.canvas.addEventListener("click", (e) => { if (document.body.classList.contains("eyedropping")) e.stopImmediatePropagation(); }, true);
  window.addEventListener("keydown", (e) => { if (dropping && e.key === "Escape") { e.stopImmediatePropagation(); setDropping(false); } }, true);

  show();
  // an accessor on the event target itself (Object.assign would copy the value once, not the getter)
  Object.defineProperty(events, "value", {
    get: () => hex,
    set: (v: string) => { const h = parseHex(v); if (h && h !== hex) setHex(h); },
  });
  return Object.defineProperty(events, "eyedropper", { value: () => setDropping(!dropping) }) as ColorPicker;
}
