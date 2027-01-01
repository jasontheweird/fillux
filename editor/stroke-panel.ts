import { cleanPaint, gradientNode, paintStroke, type Paint } from "../src/scene/paint";
import type { Doc, Shape } from "./model";

/**
 * The Stroke box, opened from the Stroke button at the foot of the left toolbar: the line of the
 * selected shapes is one of grey (the figure's own line), dashed (a part that is missing), a colour, or a gradient
 * (two colours at an angle, across each shape's own box). Dashed and a colour are one choice or the other.
 */
export type StrokeHost = {
  doc: () => Doc;
  setDoc: (d: Doc) => void;
  selected: () => ReadonlySet<number>;
  snapshot: () => void;
  render: () => void;
};
type Kind = "line" | "dash" | "color" | "gradient";
const DEFAULT_COLOR = "#d2b58f", DEFAULT_FROM = "#d2b58f", DEFAULT_TO = "#ffffff";

/** The attributes a line takes for its paint: its ink as a style, a gradient defined once in the canvas. */
export function paintAttrs(canvas: Element | null, paint: Paint | undefined, id: string): Record<string, string> {
  const p = cleanPaint(paint);
  if (!p) return {};
  if (p.kind === "gradient" && canvas) {
    const NS = "http://www.w3.org/2000/svg";
    let defs = canvas.querySelector(":scope > defs");
    if (!defs) { defs = document.createElementNS(NS, "defs"); canvas.prepend(defs); }
    defs.querySelector(`#${id}`)?.remove();
    const g = gradientNode(document, p, id);
    if (g) defs.append(g);
  }
  return { style: `--shape-ink:${paintStroke(p, id)}` };
}

const kindOf = (s: Shape): Kind => (s.ghost ? "dash" : s.paint?.kind ?? "line");

export function strokePanel(host: StrokeHost) {
  const button = document.getElementById("stroketool") as HTMLButtonElement, box = document.getElementById("strokepanel")!;
  const kinds = Array.from(box.querySelectorAll<HTMLButtonElement>("[data-stroke]"));
  const color = box.querySelector<HTMLInputElement>("#strokecolor")!, from = box.querySelector<HTMLInputElement>("#strokefrom")!, to = box.querySelector<HTMLInputElement>("#stroketo")!;
  const angle = box.querySelector<HTMLInputElement>("#strokeangle")!, angleNum = box.querySelector<HTMLInputElement>("#strokeanglenum")!;
  const picked = () => host.doc().shapes.filter((s) => host.selected().has(s.id));
  let editing = false;                                                     // one undo step per pick or drag of a control

  /** The selected shapes with this kind of line (the colour fields give the values). */
  const apply = (kind: Kind) => {
    const ids = host.selected();
    if (!ids.size) return;
    if (!editing) { host.snapshot(); editing = true; }
    const paint: Paint | undefined = kind === "color" ? { kind: "color", color: color.value } : kind === "gradient" ? { kind: "gradient", from: from.value, to: to.value, angle: Number(angle.value) || 0 } : undefined;
    host.setDoc({ ...host.doc(), shapes: host.doc().shapes.map((s) => {
      if (!ids.has(s.id)) return s;
      const { paint: _p, ghost: _g, ...rest } = s;
      return { ...rest, ...(kind === "dash" ? { ghost: true } : {}), ...(paint ? { paint } : {}) } as Shape;
    }) });
    host.render();
  };
  const current = (): Kind => { const s = picked()[0]; return s ? kindOf(s) : "line"; };
  kinds.forEach((b) => b.addEventListener("click", () => { editing = false; apply(b.dataset.stroke as Kind); editing = false; }));
  color.addEventListener("input", () => apply("color"));
  for (const el of [from, to]) el.addEventListener("input", () => apply("gradient"));
  angle.addEventListener("input", () => { angleNum.value = angle.value; apply("gradient"); });
  angleNum.addEventListener("input", () => { angle.value = angleNum.value; apply("gradient"); });
  for (const el of [color, from, to, angle, angleNum]) el.addEventListener("change", () => { editing = false; });
  button.addEventListener("click", () => { button.blur(); box.classList.toggle("on"); place(); sync(); });

  /** The box beside the button. */
  const place = () => { const r = button.getBoundingClientRect(); box.style.top = `${Math.max(52, Math.min(r.top, innerHeight - box.offsetHeight - 12))}px`; };
  /** The box shows the first selected shape's line (and is greyed with nothing selected). */
  function sync() {
    const any = picked().length > 0, k = current(), s = picked()[0];
    button.setAttribute("aria-pressed", String(box.classList.contains("on")));
    box.classList.toggle("empty", !any);
    kinds.forEach((b) => b.setAttribute("aria-pressed", String(any && b.dataset.stroke === k)));
    box.dataset.kind = any ? k : "line";
    const p = s?.paint;
    if (document.activeElement === document.body || !box.contains(document.activeElement)) {
      color.value = p?.kind === "color" ? p.color : color.value || DEFAULT_COLOR;
      if (p?.kind === "gradient") { from.value = p.from; to.value = p.to; angle.value = angleNum.value = String(p.angle); }
    }
  }
  color.value = DEFAULT_COLOR; from.value = DEFAULT_FROM; to.value = DEFAULT_TO;
  return { sync };
}
