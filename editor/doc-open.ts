import { checkDoc, cleanFills } from "./doc-check";
import type { Doc } from "./model";
import { docFromSvg } from "./filled-svg";
import { keepImagesOf } from "./image-store";
import { ontoFloor } from "./onto-floor";

/**
 * A document opened whole: from `?doc=/path.json` on this site (the doc CLI's `open` puts it there), or a .json
 * document dropped on the canvas. It is checked first (doc-check.ts); it replaces the drawing as one undo step.
 */
export type OpenHost = { load: (d: Doc) => void; say: (m: string) => void };

/** The document in some JSON text, or the reason it cannot be opened. */
export function parseDoc(text: string): Doc | string {
  let raw: unknown;
  if (text.trimStart().startsWith("<svg")) {                    // an export: its document rides in <metadata>
    raw = docFromSvg(text);
    keepImagesOf(text);
    if (!raw) return "this SVG was not exported from Fillux";
  } else try { raw = JSON.parse(text); } catch { return "not a readable JSON document"; }
  const d = raw as Doc & { title?: string; note?: string };
  const problems = checkDoc(d);
  if (problems.length) return problems.slice(0, 3).join("; ");
  const { title: _t, note: _n, ...doc } = cleanFills(d) as typeof d;
  return ontoFloor({ ...doc, nextId: doc.nextId ?? Math.max(...doc.shapes.map((s) => s.id), ...(doc.groups ?? []).map((g) => g.id)) + 1 });
}

export function openDocs(host: OpenHost) {
  const path = new URLSearchParams(location.search).get("doc");
  // only a path on this site (the editor's own server), never another address
  if (path && path.startsWith("/") && !path.startsWith("//")) {
    fetch(path).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status}`)))).then((text) => {
      const d = parseDoc(text);
      if (typeof d === "string") host.say(`Could not open ${path}: ${d}`); else { host.load(d); host.say(`Opened ${path.split("/").pop()}`); }
    }).catch((e: Error) => host.say(`Could not open ${path} (${e.message})`));
  }
  /** A dropped .json document (svg-drop.ts hands these over). */
  return async (file: File) => {
    const d = parseDoc(await file.text());
    if (typeof d === "string") host.say(`${file.name}: ${d}`); else { host.load(d); host.say(`Opened ${file.name}`); }
  };
}
