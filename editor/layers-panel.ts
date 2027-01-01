import { chainOf, groupLabel, membersOf } from "./groups";
import { baseName, dropLayer, layerName, type LayerRef } from "./layers";
import type { Doc, Group, Shape } from "./model";

/**
 * The Layers box: every shape, the top one first. Click selects (Shift or Cmd adds),
 * double-click renames, the eye hides (not drawn, not exported), the lock stops it being picked on the canvas, and
 * dragging a row moves the shape up or down the stack. Groups (Cmd+G) show as a row with their shapes and groups
 * indented below it: click selects the whole group, double-click renames it, the eye and lock act on all its shapes; a
 * shape dropped on a row joins that row's group. A group folds to one row and is dragged as one layer; a Clip Group
 * starts folded, so a layer dragged past it does not fall into it. Dropped on the lower edge of an
 * open group's last row, or under the list, a layer goes below the group, outside it.
 */
export type LayersHost = {
  doc: () => Doc;
  selected: () => ReadonlySet<number>;
  select: (ids: Set<number>) => void;
  change: (shapes: Shape[]) => void;      // replace the document's shapes, with an undo step, and redraw
  changeDoc: (doc: Doc) => void;          // replace the whole document (groups too), with an undo step, and redraw
};
const GROUP = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect class="ic-axis" x="4" y="4" width="10" height="10" rx="1"/><rect class="ic-axis" x="10" y="10" width="10" height="10" rx="1"/></svg>`;

const CHEVRON = `<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path class="ic-axis" d="M8 5l8 7-8 7"/></svg>`;
const EYE = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path class="ic-axis" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z"/><circle class="ic-axis" cx="12" cy="12" r="2.6"/></svg>`;
const SHUT = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path class="ic-axis" d="M3 11c2.5 3 5.6 4.5 9 4.5s6.5-1.5 9-4.5M6 14.5 4.5 17M12 15.5V18.5M18 14.5l1.5 2.5"/></svg>`;
const LOCK = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect class="ic-axis" x="5" y="11" width="14" height="9" rx="1.5"/><path class="ic-axis" d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
const OPEN = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect class="ic-axis" x="5" y="11" width="14" height="9" rx="1.5"/><path class="ic-axis" d="M8 11V8a4 4 0 0 1 7.6-1.7"/></svg>`;

export function layersPanel(host: LayersHost): { sync: () => void } {
  const list = document.getElementById("layerlist") as HTMLUListElement;
  let drawnFor = "", dragging: LayerRef | null = null, renaming: number | null = null;
  const folded = new Map<number, boolean>();                                 // groups folded or opened by hand
  const isFolded = (g: Group) => folded.get(g.id) ?? g.clip !== undefined;

  const edit = (id: number, patch: Partial<Shape>) => host.change(host.doc().shapes.map((s) => (s.id === id ? ({ ...s, ...patch } as Shape) : s)));
  const iconButton = (svg: string, label: string, on: () => void) => {
    const b = document.createElement("button");
    b.className = "lbtn"; b.innerHTML = svg; b.title = label; b.setAttribute("aria-label", label);
    b.addEventListener("click", (e) => { e.stopPropagation(); on(); });
    return b;
  };

  const groupName = groupLabel;
  type Drop = { at: LayerRef; where: "above" | "below" | "inside"; mark: "drop-above" | "drop-below" | "drop-in" | "drop-out" };
  const clearMarks = () => list.querySelectorAll(".drop-above, .drop-below, .drop-in, .drop-out, .dragging").forEach((n) => n.classList.remove("drop-above", "drop-below", "drop-in", "drop-out", "dragging"));
  const drop = (d: Drop) => { const from = dragging, doc = host.doc(); dragging = null; clearMarks(); if (!from) return; const next = dropLayer(doc, from, d.at, d.where); if (next !== doc) host.changeDoc(next); };
  /** Makes a row draggable, and a place to drop on: `place` says where a drop at this height (0 top, 1 bottom) goes. */
  const draggable = (li: HTMLLIElement, ref: LayerRef, place: (y: number) => Drop) => {
    const placeAt = (e: DragEvent) => { const r = li.getBoundingClientRect(); return place((e.clientY - r.top) / r.height); };
    const marks = ["drop-above", "drop-below", "drop-in", "drop-out"];
    li.draggable = true;
    li.addEventListener("dragstart", (e) => { dragging = ref; e.dataTransfer?.setData("text/plain", "layer"); li.classList.add("dragging"); });
    li.addEventListener("dragend", () => { dragging = null; clearMarks(); });
    li.addEventListener("dragover", (e) => { if (!dragging || JSON.stringify(dragging) === JSON.stringify(ref)) return; e.preventDefault(); const m = placeAt(e).mark; for (const c of marks) li.classList.toggle(c, c === m); });
    li.addEventListener("dragleave", () => li.classList.remove(...marks));
    li.addEventListener("drop", (e) => { if (!dragging) return; e.preventDefault(); e.stopPropagation(); drop(placeAt(e)); });
  };
  // under the last row: to the very bottom, outside every group
  list.addEventListener("dragover", (e) => { if (dragging && e.target === list) e.preventDefault(); });
  list.addEventListener("drop", (e) => {
    const doc = host.doc(), last = doc.shapes[0];
    if (!dragging || e.target !== list || !last) return;
    e.preventDefault();
    const top = chainOf(doc, last.group).pop();
    drop({ at: top === undefined ? { shape: last.id } : { group: top }, where: "below", mark: "drop-below" });
  });
  // a group's row: selects, hides, locks and renames the whole group
  const groupRow = (g: Group, depth: number): HTMLLIElement => {
    const doc = host.doc(), ids = membersOf(doc, g.id), shapes = doc.shapes.filter((s) => ids.includes(s.id)), sel = host.selected();
    const allHidden = shapes.every((s) => s.hidden), allLocked = shapes.every((s) => s.locked);
    const li = document.createElement("li");
    li.className = "layer group" + (ids.length && ids.every((i) => sel.has(i)) ? " on" : "") + (allHidden ? " hidden" : "") + (isFolded(g) && ids.some((i) => sel.has(i)) && !ids.every((i) => sel.has(i)) ? " part" : "");
    li.style.paddingLeft = 4 + depth * 12 + "px";
    const shut = isFolded(g);
    if (renaming !== -g.id) draggable(li, { group: g.id }, (y) => (y < 0.5 ? { at: { group: g.id }, where: "above", mark: "drop-above" } : shut ? { at: { group: g.id }, where: "below", mark: "drop-below" } : { at: { group: g.id }, where: "inside", mark: "drop-in" }));
    const setAll = (patch: Partial<Shape>) => host.change(doc.shapes.map((s) => (ids.includes(s.id) ? ({ ...s, ...patch } as Shape) : s)));
    li.append(iconButton(allHidden ? SHUT : EYE, allHidden ? "Show" : "Hide", () => setAll({ hidden: !allHidden })), iconButton(allLocked ? LOCK : OPEN, allLocked ? "Unlock" : "Lock", () => setAll({ locked: !allLocked })));
    const fold = iconButton(CHEVRON, shut ? "Show what is in it" : "Fold to one row", () => { folded.set(g.id, !shut); sync(); });
    fold.classList.add("lfold"); fold.setAttribute("aria-expanded", String(!shut)); li.append(fold);
    const icon = document.createElement("span"); icon.className = "lgroup"; icon.innerHTML = GROUP; li.append(icon);
    if (renaming === -g.id) {
      const input = document.createElement("input");
      input.value = groupName(doc, g); input.className = "lname";
      const done = (keep: boolean) => { if (renaming !== -g.id) return; renaming = null; drawnFor = ""; const v = input.value.trim(); if (keep && v && v !== groupName(doc, g)) host.changeDoc({ ...doc, groups: (doc.groups ?? []).map((x) => (x.id === g.id ? { ...x, name: v } : x)) }); else sync(); };
      input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
      input.addEventListener("blur", () => done(true));
      li.append(input);
      queueMicrotask(() => { input.focus(); input.select(); });
    } else { const name = document.createElement("span"); name.className = "lname"; name.textContent = groupName(doc, g); li.append(name); }
    li.addEventListener("click", () => host.select(new Set(ids)));
    li.addEventListener("dblclick", () => { renaming = -g.id; drawnFor = ""; sync(); });
    return li;
  };

  /** `ends`: the groups this row is the last one of, the outermost last. */
  const row = (s: Shape, sel: boolean, depth: number, ends: readonly number[]): HTMLLIElement => {
    const li = document.createElement("li");
    li.className = "layer" + (sel ? " on" : "") + (s.hidden ? " hidden" : "") + (s.locked ? " locked" : "");
    li.style.paddingLeft = 4 + depth * 12 + "px";
    li.setAttribute("role", "option"); li.setAttribute("aria-selected", String(sel));
    li.append(
      iconButton(s.hidden ? SHUT : EYE, s.hidden ? "Show" : "Hide", () => {
        edit(s.id, { hidden: !s.hidden });
        if (!s.hidden) host.select(new Set([...host.selected()].filter((i) => i !== s.id)));   // a hidden shape leaves the selection
      }),
      iconButton(s.locked ? LOCK : OPEN, s.locked ? "Unlock" : "Lock", () => edit(s.id, { locked: !s.locked })),
    );
    if (renaming === s.id) {
      const input = document.createElement("input");
      input.value = baseName(s); input.className = "lname";
      const done = (keep: boolean) => { if (renaming !== s.id) return; renaming = null; drawnFor = ""; if (keep && input.value.trim() && input.value.trim() !== baseName(s)) edit(s.id, { name: input.value.trim() }); else sync(); };
      input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
      input.addEventListener("blur", () => done(true));
      li.append(input);
      queueMicrotask(() => { input.focus(); input.select(); });
    } else {
      const name = document.createElement("span");
      name.className = "lname"; name.textContent = layerName(s);
      li.append(name);
    }
    li.addEventListener("click", (e) => {
      const cur = new Set(host.selected());
      if (e.shiftKey || e.metaKey || e.ctrlKey) { if (cur.has(s.id)) cur.delete(s.id); else cur.add(s.id); host.select(cur); }
      else host.select(new Set([s.id]));
    });
    li.addEventListener("dblclick", () => { renaming = s.id; drawnFor = ""; sync(); });
    // dropped on its upper half: above it; on the lower half: below it, in its group; on the lower edge of a group's last
    // row: below that group, outside it
    const out = ends.at(-1), EDGE = 0.7;
    if (renaming !== s.id) draggable(li, { shape: s.id }, (y) => (y < 0.5 ? { at: { shape: s.id }, where: "above", mark: "drop-above" }
      : out !== undefined && y > EDGE ? { at: { group: out }, where: "below", mark: "drop-out" } : { at: { shape: s.id }, where: "below", mark: "drop-below" }));
    return li;
  };

  const sync = () => {
    const shapes = host.doc().shapes, sel = host.selected();
    const doc = host.doc();
    const key = JSON.stringify([shapes.map((s) => [s.id, s.name, s.hidden, s.locked, s.group, JSON.stringify(s.repeats ?? s.repeat ?? null), s.kind, s.kind === "profile" ? [s.profile.outer.length, s.thickness > 0.01] : 0]), doc.groups ?? [], [...folded], [...sel], renaming]);
    if (key === drawnFor) return;
    drawnFor = key;
    // top shape first; a group's row opens where its first shape comes, its shapes and inner groups indented under it
    const rows: HTMLLIElement[] = [], open: number[] = [];
    const down = [...shapes].reverse(), chains = down.map((s) => chainOf(doc, s.group).reverse());   // each outermost first
    for (const [i, s] of down.entries()) {
      const chain = chains[i], later = new Set(chains.slice(i + 1).flat());
      let keep = 0;
      while (keep < open.length && keep < chain.length && open[keep] === chain[keep]) keep++;
      open.length = keep;
      const groups = chain.map((id) => doc.groups!.find((x) => x.id === id)!), shutAt = groups.findIndex(isFolded);
      for (let d = keep; d < chain.length; d++) { if (shutAt < 0 || d <= shutAt) rows.push(groupRow(groups[d], d)); open.push(chain[d]); }
      if (shutAt < 0) rows.push(row(s, sel.has(s.id), chain.length, [...chain].reverse().filter((g) => !later.has(g))));
    }
    list.replaceChildren(...rows);
    if (!shapes.length) { const li = document.createElement("li"); li.className = "empty"; li.textContent = "No shapes yet"; list.append(li); }
  };
  return { sync };
}
