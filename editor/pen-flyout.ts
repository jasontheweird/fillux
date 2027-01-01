/**
 * The path tools fold into the Pen: Curvature, Add / Delete / Convert
 * Anchor, Line and Stroke sit in a flyout that opens while the pointer is on the Pen or on the flyout, as in
 * Illustrator. Their keys still work.
 */
const FOLDED = ['[data-tool="curvature"]', '[data-tool="anchoradd"]', '[data-tool="anchordel"]', '[data-tool="anchorconvert"]', '[data-tool="line"]', "#stroketool"];

export function penFlyout(): void {
  const toolbar = document.getElementById("toolbar"), pen = toolbar?.querySelector<HTMLElement>('[data-tool="pen"]');
  if (!toolbar || !pen) return;
  const folded = FOLDED.map((sel) => toolbar.querySelector<HTMLElement>(sel)).filter((b): b is HTMLElement => !!b);
  const group = document.createElement("div"), fly = document.createElement("div");
  group.className = "pen-group"; fly.className = "pen-fly"; fly.setAttribute("role", "group"); fly.setAttribute("aria-label", "Path tools");
  pen.replaceWith(group);
  group.append(pen, fly);
  fly.append(...folded);
  // the Pen shows a small corner mark, and lights up when one of its folded tools is the one in use
  const mark = () => group.classList.toggle("on", folded.some((b) => b.getAttribute("aria-pressed") === "true" || b.classList.contains("on")));
  new MutationObserver(mark).observe(fly, { attributes: true, subtree: true, attributeFilter: ["aria-pressed", "class"] });
  mark();
}
