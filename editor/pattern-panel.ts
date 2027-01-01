import { TOKENS } from "../src/scene/fill-paint";
import { artKey } from "../src/scene/pattern-art";
import { cleanPattern, PATTERN_KINDS, PATTERN_SIZE, patternCss, type Pattern } from "../src/scene/pattern";
import { PX_PER_UNIT } from "./model";
import { addPattern, loadPatterns, patternFromSvg, storePatterns, type KeptPattern } from "./pattern-import";

/**
 * The Fill box's pattern part: dots, stripes or squiggles over the plain fill; the two colours (Marks
 * and Background: the one picked is what the colour picker sets), the size from one mark to the next in px as Figma gets
 * it,  and the angle. The user's own patterns
 * come after the three: from an SVG file, or (in the Figma plugin, which sends it as a "pattern-art" event) from what is
 * selected on the canvas; kept like the saved colours, a right-click removes one. The box (fill-panel.ts) owns the selection; this part shows one pattern and hands back the edited one.
 */
export type PatternHost = {
  /** Put this pattern on the selected shapes (one undo step when `undoable`). */
  apply: (p: Pattern, undoable: boolean) => void;
  /** Which of the two colours is picked changed: the colour picker shows it. */
  picked: () => void;
  /** The background an own pattern brought along (one undo step with the pattern). */
  ground: (hex: string) => void;
  say: (m: string) => void;
};
const NAMES: Record<(typeof PATTERN_KINDS)[number], string> = { dots: "Dots", stripes: "Stripes", squiggle: "Squiggle" };

export function patternPanel(box: HTMLElement, host: PatternHost) {
  const q = <T extends Element>(s: string) => box.querySelector<T>(s)!;
  const panel = q<HTMLElement>(".patt"), kinds = q<HTMLElement>(".patt-kinds"), sizeIn = q<HTMLInputElement>("#pattsize"), angleIn = q<HTMLInputElement>("#pattangle");
  const marks = q<HTMLButtonElement>(".patt-marks"), ground = q<HTMLButtonElement>(".patt-ground");
  let shown: Pattern | null = null, last: Pattern | null = null, under: string = TOKENS.paper, part: "marks" | "ground" = "marks";

  const store = () => (typeof localStorage === "undefined" ? undefined : localStorage);
  let own: KeptPattern[] = loadPatterns(store());
  let builtIn = PATTERN_SIZE.start;                                            // the last size a built-in one had: an own one's is a repeat's width
  const button = (title: string, click: () => void) => { const b = document.createElement("button"); b.title = title; b.setAttribute("aria-label", title); b.addEventListener("click", click); return b; };
  function fillKinds() {
    kinds.replaceChildren(...PATTERN_KINDS.map((kind) => {
      const b = button(NAMES[kind], () => { if (!shown) return; const { art: was, ...rest } = shown; edit({ ...rest, kind, size: was ? builtIn : shown.size }); });
      b.dataset.kind = kind;
      return b;
    }), ...own.map((k) => {
      const b = button(`${k.art.name}: click to use it, right-click to remove it from this list`, () => useOwn(k));
      b.dataset.kind = "art"; b.dataset.art = artKey(k.art);
      b.addEventListener("contextmenu", (e) => { e.preventDefault(); own = own.filter((q) => q !== k); storePatterns(store(), own); fillKinds(); draw(); });
      return b;
    }));
  }
  /** One of the user's own on the selection, in its own colours, over its own background if it has one. */
  function useOwn({ art, size }: KeptPattern) {
    if (!shown) return;
    if (!shown.art) builtIn = shown.size;
    part = "marks";
    if (art.ground) under = art.ground;
    edit({ kind: "art", art, color: art.colors[0], size, angle: shown.angle, ...(shown.wrap ? { wrap: true } : {}) });
    if (art.ground) host.ground(art.ground);
  }
  function take(svg: string, name: string) {
    const got = patternFromSvg(svg, name);
    if (typeof got === "string") { host.say(got); return; }
    const k = { art: got.art, size: Math.min(PATTERN_SIZE.max, Math.max(PATTERN_SIZE.min, got.width / PX_PER_UNIT)) };
    own = addPattern(own, k); storePatterns(store(), own);
    fillKinds(); useOwn(k); draw();
    host.say(`“${got.art.name}” is a pattern now. Size sets how wide one repeat is.`);
  }
  const file = q<HTMLInputElement>("#pattfile");
  q<HTMLButtonElement>(".patt-add").addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    const f = file.files?.[0];
    file.value = "";
    if (f) f.text().then((t) => take(t, f.name.replace(/\.svg$/i, "")), () => host.say("That file could not be read."));
  });
  document.addEventListener("pattern-art", (e) => { const { svg, name } = (e as CustomEvent<{ svg: string; name: string }>).detail; take(svg, name); });
  fillKinds();
  function draw() {
    if (!shown) return;
    for (const b of Array.from(kinds.children) as HTMLButtonElement[]) {
      const kind = b.dataset.kind as (typeof PATTERN_KINDS)[number] | "art", k = own.find((q) => artKey(q.art) === b.dataset.art), here = !!k && !!shown.art && artKey(shown.art) === b.dataset.art;
      const { art: _a, ...plain } = shown;
      b.style.background = k ? patternCss({ ...shown, kind: "art", art: k.art, angle: 0, color: here ? shown.color : k.art.colors[0] }, here ? under : k.art.ground ?? under) : patternCss({ ...plain, kind }, under);
      b.setAttribute("aria-pressed", String(k ? here : kind === shown.kind));
    }
    // several colours of its own: only the background is left to set
    marks.disabled = !!shown.art && shown.art.colors.length > 1;
    if (marks.disabled) part = "ground";
    marks.title = marks.disabled ? "This pattern keeps its own colours" : "The picker and colours set the marks";
    marks.style.setProperty("--c", shown.color); ground.style.setProperty("--c", under);
    marks.setAttribute("aria-pressed", String(part === "marks")); ground.setAttribute("aria-pressed", String(part === "ground"));
    ways.forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.wrap === "on") === !!shown!.wrap)));
    if (document.activeElement !== sizeIn) sizeIn.value = String(Math.round(shown.size * PX_PER_UNIT * 10) / 10);
    if (document.activeElement !== angleIn) angleIn.value = String(Math.round(shown.angle));
  }
  const edit = (p: Pattern, undoable = true) => { shown = last = p; draw(); host.apply(p, undoable); };
  const pick = (p: "marks" | "ground") => { part = p; draw(); host.picked(); };
  marks.addEventListener("click", () => pick("marks"));
  ground.addEventListener("click", () => pick("ground"));
  const typed = (el: HTMLInputElement, make: (v: number) => Partial<Pattern>) => {
    el.addEventListener("change", () => { const p = shown && el.value.trim() !== "" ? cleanPattern({ ...shown, ...make(Number(el.value)) }) : null; if (p) edit(p); else draw(); });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") el.blur(); });
    el.addEventListener("blur", draw);                                         // out of range: the box shows what was taken
  };
  typed(sizeIn, (v) => ({ size: v / PX_PER_UNIT }));
  typed(angleIn, (angle) => ({ angle }));
  const ways = Array.from(box.querySelectorAll<HTMLButtonElement>(".patt-wrap button"));
  ways.forEach((b) => b.addEventListener("click", () => {
    if (!shown || !!shown.wrap === (b.dataset.wrap === "on")) return;
    const { wrap: _w, ...flat } = shown;
    edit(b.dataset.wrap === "on" ? { ...flat, wrap: true } : flat);
  }));

  return {
    /** Show the selection's pattern (null: it has none) over this background colour. */
    show(p: Pattern | null, fill: string | null) {
      if (!shown && p) part = "marks";
      shown = p; under = fill ?? under;
      if (p) last = p;
      panel.hidden = !p;
      draw();
    },
    /** Turn the selection's fill into a pattern: the last one used, its marks never the colour of the fill under them. */
    start(fill: string | null) {
      if (shown) return;
      const p = last ?? { kind: "dots" as const, color: TOKENS.ink, size: PATTERN_SIZE.start, angle: 0, wrap: true };
      part = "marks";
      if (fill) under = fill;
      edit(p.color === under ? { ...p, color: under === TOKENS.ink ? TOKENS.paper : TOKENS.ink } : p);
    },
    /** The colour picker set a colour: true when the marks took it, false when it is the background's (the plain fill). */
    colour(hex: string, undoable: boolean): boolean {
      if (!shown || part !== "marks") return false;
      edit({ ...shown, color: hex }, undoable);
      return true;
    },
    shown: () => shown,
    /** The marks' colour when that is what the picker sets, else null. */
    markColour: () => (shown && part === "marks" ? shown.color : null),
  };
}
