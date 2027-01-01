import { isImage } from "./image-store";
import type { MeshScene, SceneGroup } from "../src/scene/mesh-scene";
import { membersOf } from "./groups";
import { norm, type V3 } from "../src/model/geom";
import { LINE_INK, LINE_WEIGHT, meshOf, outlineOf, VIEWS, type Doc, type Shape } from "./model";
import type { Part } from "./part";
import { filledSvg, type ExportFacing } from "./filled-svg";
import { facingOf } from "./decals";
import { layerName } from "./layers";
import { expandRepeat } from "./repeat-expand";
import { patternUse } from "./pattern-frames";

/**
 * The current drawing as a scene: solids as faces in the Iso camera, plus the editable document. Each repeat
 * copy is its own part (so copies rise on hover one by one, and appear one after another); hidden layers are left out;
 * the rest keep their layer order (Arrange), so coplanar shapes cover as in the editor. Its camera frame is the one set by hand
 * through the camera (camera-view.ts), else the figure and all its motion (rig.ts frameOf).
 */
export function sceneOf(doc: Doc, id: string, title: string): MeshScene {
  const v = VIEWS.iso, groups = groupsFor(doc), at = new Map(groups.map((g, i) => [g.id, i]));
  const meshes = partsOf(doc).map((p) => ({ ...p.mesh, ghost: p.ghost, stroke: LINE_WEIGHT, ...(p.paint ? { paint: p.paint } : {}), ...(p.anims?.length ? { anims: p.anims, copy: p.copy, copies: p.copies, frame: p.frame } : {}), ...(p.group !== undefined && at.has(p.group) ? { group: at.get(p.group) } : {}) }));
  const sceneGroups: SceneGroup[] = groups.map((g) => ({ ...(g.anims?.length ? { anims: g.anims, copy: g.seq ?? 0, copies: 1 } : {}), ...(g.parent !== undefined && at.has(g.parent) ? { parent: at.get(g.parent) } : {}) }));
  return { id, title, camera: { az: v.az, k: v.k }, meshes, ...(groups.length ? { groups: sceneGroups } : {}), doc, stack: true, ink: LINE_INK, ...(doc.frame ? { view: doc.frame } : {}), ...(doc.motion ? { motion: doc.motion } : {}) };
}
/** The groups that hold a visible shape (a scene's groups refer to each other by place in this list). */
const groupsFor = (doc: Doc) => (doc.groups ?? []).filter((g) => membersOf(doc, g.id).some((i) => !doc.shapes.find((s) => s.id === i)?.hidden));

/** A shape's own directions (width, height, face) as unit world vectors: a drawn shape's plane, or the world's for a solid. */
export const ownAxes = (s: Shape): [V3, V3, V3] => (s.kind === "profile" ? [norm(s.plane.u), norm(s.plane.v), norm(s.plane.n)] : [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
/** Each visible shape as its own part, every repeat copy too, named after its layer (for the layered export). */
export function partsOf(doc: Doc): Part[] {
  let next = doc.nextId;
  return doc.shapes.filter((s) => !s.hidden).flatMap((s, layer) => {
    const copies = expandRepeat(s, () => next++), name = layerName({ ...s, repeats: undefined, repeat: undefined });
    // a shape's place among shapes animated together comes before its own copies: copy (seq × copies + i)
    return copies.map((c, i) => ({ id: s.id, ...(s.on !== undefined ? { on: s.on, ...(c.kind === "profile" ? { facing: facingOf(c) } : {}) } : {}), name: copies.length > 1 ? `${name} · ${i + 1}` : name, mesh: meshOf(c), frame: ownAxes(c), ghost: s.ghost, paint: s.paint, fill: s.fill, faceFills: s.faceFills, ...(s.gradient ? { gradient: s.gradient } : {}), patterns: patternUse(c), layer,
      ...(c.kind === "profile" && c.path && c.thickness <= 0.01 && !c.ball ? { curve: { path: c.path, plane: c.plane, strokeWidth: c.path.outer.closed ? undefined : c.stroke?.width, strokeColor: c.stroke?.fill } } : {}),
      ...(outlineOf(c) ? { outline: { color: outlineOf(c)!.fill, width: outlineOf(c)!.width } } : {}), ...(isImage(s) && c.kind === "profile" ? { image: { info: s.image, shape: c } } : {}), anims: s.anims, copy: (s.seq ?? 0) * copies.length + i, copies: copies.length, group: s.group }));
  });
}
/** The SVG for a file or for Figma: every part its own movable group (layered-svg.ts). */
export const editableSvg = (doc: Doc, scene: MeshScene, facing?: ExportFacing, straight = false) => filledSvg(doc, scene.title, facing, straight);

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "figure";

/** Wires the export buttons: place in Figma, SVG file, copy as SVG. `facing`: the way the editor looks at the drawing
 * now, which every export follows (filled-svg.ts exportCamera). */
export function exportsFor(getDoc: () => Doc, status: HTMLElement, facing: () => ExportFacing) {
  const name = document.getElementById("name") as HTMLInputElement;
  const scene = () => { const t = name.value.trim() || "Untitled figure"; return sceneOf(getDoc(), slug(t), t); };
  const say = (m: string) => { status.textContent = m; };
  const empty = () => { if (!getDoc().shapes.some((s) => !s.hidden)) { say("Draw something first."); return true; } return false; };

  // the plugin window answers this request itself (plugin/bridge.ts): nothing goes over the network
  document.getElementById("save")!.addEventListener("click", async () => {
    if (empty()) return;
    const s = scene();
    try {
      const r = await fetch("/api/place", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: s.id, name: s.title, svg: filledSvg(getDoc(), s.title, facing()) }) });
      const j = await r.json().catch(() => ({ error: "nothing here can take it" }));
      say(r.ok ? `Sent “${s.title}” to ${j.file}.` : `Not placed: ${j.error}`);
    } catch { say("Not placed: this page is not running inside Figma."); }
  });
  document.getElementById("svg")!.addEventListener("click", () => {
    if (empty()) return;
    const s = scene(), blob = new Blob([editableSvg(getDoc(), s, facing())], { type: "image/svg+xml" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = s.id + ".svg"; a.click(); URL.revokeObjectURL(a.href);
    say(`Downloaded ${s.id}.svg`);
  });
  document.getElementById("figma")!.addEventListener("click", async () => {
    if (empty()) return;
    try { await navigator.clipboard.writeText(editableSvg(getDoc(), scene(), facing())); say("SVG copied. Paste in Figma (Cmd+V): every shape is its own group, so it can be moved."); }
    catch { say("The browser refused the clipboard. Use the SVG button and drag the file into Figma."); }
  });
}
