/**
 * The plugin window with the drawing tool in it, after boot (ui.ts). The editor (../editor) runs here
 * unchanged; this file adds the Figma side: Place / Update, New, Edit selected, opening the document stored on a Figma
 * object, and resizing.
 */
import { toSandbox } from "./bridge";
import { brand } from "./brand";
import { windowEdges } from "./window-edges";
import "../editor/editor";
import { keepImage } from "../editor/image-store";
import "./fonts";

type FromSandbox =
  | { type: "open"; doc: string; name: string; images?: Record<string, string> }
  | { type: "new" }
  | { type: "placed"; name: string; replaced: boolean }
  | { type: "pattern-art"; svg: string; name: string }
  | { type: "pattern-none"; why: string }
  | { type: "selection"; name: string | null; editing: boolean };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const status = $("status"), saveBtn = $<HTMLButtonElement>("save"), nameInput = $<HTMLInputElement>("name");

function say(m: string): void {
  if (!status) return;
  status.textContent = m;
  status.classList.add("on");
  window.setTimeout(() => status.classList.remove("on"), 3000);
}

/** Opens a document the way the editor opens a dropped .json file (svg-drop.ts, doc-open.ts): one undo step, checked first. */
function openDoc(doc: string, name: string): void {
  const canvas = document.getElementById("view");
  if (!canvas) { say("The editor canvas is missing."); return; }
  const file = new File([doc], `${name || "object"}.json`, { type: "application/json" });
  const dt = new DataTransfer();
  dt.items.add(file);
  canvas.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
}

// the editor's Save button only starts the placing (bridge.ts): Figma is still at work when it says it is done
const SENT = /^Sent\b/;
if (status) new MutationObserver(() => {
  if (SENT.test(status.textContent ?? "")) status.textContent = "Placing in Figma…";
}).observe(status, { childList: true, characterData: true, subtree: true });

// Tab alone turned the editor to the web figure's camera (camera-view.ts), which means nothing in Figma. In the plugin
// Tab opens every side box, Tab again folds them all but File. Caught
// here first (a capture listener on window runs before the editor's); Tab inside a field still moves between fields.
window.addEventListener("keydown", (e) => {
  if (e.key !== "Tab" || e.shiftKey) return;
  if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!e.repeat) toggleBoxes();
}, true);

/** Tab: any box folded, open them all; all open, fold them all but File (it holds Place in Figma). Through the boxes'
 * own buttons, so the editor (dock.ts) remembers the state as usual. */
function toggleBoxes(): void {
  const boxes = Array.from(document.querySelectorAll<HTMLElement>(".dock .panel"));
  if (boxes.some((b) => b.classList.contains("collapsed")))
    boxes.filter((b) => b.classList.contains("collapsed")).forEach((b) => b.querySelector<HTMLButtonElement>(".mini")?.click());
  else boxes.filter((b) => b.id !== "filepanel").forEach((b) => b.querySelector<HTMLButtonElement>(".collapse")?.click());
}
window.addEventListener("keyup", (e) => { if (e.key === "Tab" && !e.shiftKey) e.stopImmediatePropagation(); }, true);

// the keyboard sheet (engine/editor/shortcuts.ts) as the plugin works: Tab opens / folds the boxes, no camera
function sheetRows(): void {
  const sheet = document.getElementById("keysheet");
  if (!sheet) return;
  const rowOf = (keys: string) => Array.from(sheet.querySelectorAll("dt")).find((dt) => dt.textContent === keys);
  const set = (keys: string, newKeys: string, what: string) => { const dt = rowOf(keys); if (!dt) return; dt.textContent = newKeys; if (dt.nextElementSibling) dt.nextElementSibling.textContent = what; };
  const drop = (keys: string) => { const dt = rowOf(keys); dt?.nextElementSibling?.remove(); dt?.remove(); };
  set("Tab (hold)", "Tab", "Open every side box; again: fold them (File stays open)");
  set("Shift Tab", "Shift Tab", "Fold every open box to its icon; again: open them all");
  for (const k of ["Camera button", "Camera: wheel / drag", "Camera: double-click"]) drop(k);
  const camera = Array.from(sheet.querySelectorAll("h3")).find((h) => h.textContent === "Camera");
  if (camera) camera.textContent = "Boxes";
}
sheetRows();

// the name and mark in the header: Fillux, "Fi" (no "Figma" in the name: Figma's brand rules)
const { name: pluginName, mark } = brand(), brandBox = document.querySelector<HTMLElement>("header .brandbox");
if (brandBox) {
  brandBox.title = pluginName;
  brandBox.innerHTML = `<span class="fi-logo" aria-hidden="true">${mark}</span><span class="fi-name">${pluginName}</span>`;
}

// the plugin bar: what Place does, New, and Edit selected
const bar = document.createElement("div");
bar.id = "figmabar";
bar.innerHTML = `<span id="fb-mode">New object</span><button id="fb-edit" hidden>Edit selected</button><button id="fb-new" title="Start an empty drawing (the Figma object stays as it is)">New</button><button id="fb-min" title="Minimize to this bar; the plugin stays open, so it comes back at once" aria-label="Minimize">–</button>`;
document.querySelector("header")?.appendChild(bar);
const mode = $("fb-mode")!, editBtn = $<HTMLButtonElement>("fb-edit")!;

function setEditing(name: string | null): void {
  mode.textContent = name ? `Editing “${name}”` : "New object";
  if (saveBtn) { saveBtn.textContent = name ? "Update in Figma" : "Place in Figma"; saveBtn.title = name ? "Replace the object in Figma with this drawing" : "Put this drawing on the Figma canvas as layers"; }
}
setEditing(null);
$("fb-new")!.addEventListener("click", () => toSandbox({ type: "new" }));
editBtn.addEventListener("click", () => { setCollapsed(false); toSandbox({ type: "edit-selected" }); });

// minimized: Figma takes seconds to start a plugin again, so instead of closing it the window folds
// to its header bar and opens again at once; Edit on a selected object opens it too
const minBtn = $<HTMLButtonElement>("fb-min")!;
function setCollapsed(on: boolean): void {
  if (document.body.classList.contains("collapsed") === on) return;
  document.body.classList.toggle("collapsed", on);
  minBtn.textContent = on ? "⤢" : "–";
  minBtn.title = on ? "Open the builder again" : "Minimize to this bar; the plugin stays open, so it comes back at once";
  minBtn.setAttribute("aria-label", on ? "Open" : "Minimize");
  toSandbox({ type: on ? "collapse" : "expand" });
}
minBtn.addEventListener("click", () => setCollapsed(!document.body.classList.contains("collapsed")));

// a pattern out of what is selected in Figma (engine/editor/pattern-panel.ts takes it from here)
const patternBtn = document.querySelector<HTMLButtonElement>(".patt-figma");
if (patternBtn) { patternBtn.hidden = false; patternBtn.addEventListener("click", () => toSandbox({ type: "pattern-selection" })); }

window.addEventListener("message", (e: MessageEvent) => {
  const m = (e.data as { pluginMessage?: FromSandbox } | null)?.pluginMessage;
  if (!m) return;
  switch (m.type) {
    case "open":
      if (nameInput) nameInput.value = m.name;
      for (const [id, url] of Object.entries(m.images ?? {})) keepImage(id, url);
      openDoc(m.doc, m.name);
      setEditing(m.name);
      editBtn.hidden = true;
      break;
    case "new": setEditing(null); break;
    case "pattern-art": document.dispatchEvent(new CustomEvent("pattern-art", { detail: { svg: m.svg, name: m.name } })); break;
    case "pattern-none": say(m.why); break;
    case "placed":
      setEditing(m.name);
      // after the editor's own Save message (exports.ts) has been written
      window.setTimeout(() => say(m.replaced ? `Updated “${m.name}” in Figma.` : `Placed “${m.name}” in Figma. Select it and press Edit in ${pluginName} to change it later.`), 0);
      break;
    case "selection":
      editBtn.hidden = !m.name || m.editing;
      editBtn.textContent = m.name ? `Edit “${m.name}”` : "Edit selected";
      break;
  }
});

windowEdges(toSandbox);

toSandbox({ type: "ready" });
