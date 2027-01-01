/**
 * Runs before the editor (ui.ts imports it first). The editor can also run on a small web server; in a Figma
 * plugin window there is no server (and the page's origin is "null"), so its calls are answered here:
 *  - POST /api/place (the editor's Save button, editor/exports.ts) places the drawing in Figma instead;
 *  - any other /api/… call answers 404, which the editor already treats as "no server".
 * Nothing in the engine is changed.
 */
export type ToSandbox =
  | { type: "ready" }
  | { type: "place"; svg: string; name: string }
  | { type: "new" }
  | { type: "edit-selected" }
  | { type: "pattern-selection" }
  | { type: "resize-start"; width: number }
  | { type: "resize"; width: number; height: number; left?: boolean }   // left: the right edge stays where it is
  | { type: "collapse" }
  | { type: "expand" }
  | { type: "storage-get" }
  | { type: "storage-set"; items: Record<string, string> }
  | { type: "font-list" }
  | { type: "outline"; id: number; font: string; content: string; size: number; wrap?: number };

/** Who gets the window's messages. A window opened from a web address names itself to Figma (`pluginId`) and talks to Figma only. */
let post: { to: string; extra: Record<string, string> } = { to: "*", extra: {} };
export const talkTo = (to: string): void => { post = { to, extra: { pluginId: "*" } }; };
export const toSandbox = (m: ToSandbox): void => parent.postMessage({ pluginMessage: m, ...post.extra }, post.to);

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

/** The browser's own fetch, for a window that does have a server (a test page). */
export const realFetch: typeof fetch | undefined = typeof window.fetch === "function" ? window.fetch.bind(window) : undefined;

window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = urlOf(input);
  if (url === "/api/place") {
    let body: { svg?: unknown; name?: unknown };
    try { body = JSON.parse(String(init?.body ?? "{}")); } catch { return json({ error: "the drawing could not be read" }, 400); }
    if (typeof body.svg !== "string") return json({ error: "the drawing could not be read" }, 400);
    toSandbox({ type: "place", svg: body.svg, name: typeof body.name === "string" ? body.name : "Drawing" });
    return json({ file: "Figma" });
  }
  if (url.startsWith("/api/")) return json({ error: "not in the Figma plugin" }, 404);
  if (!realFetch) throw new TypeError("fetch is not available");
  return realFetch(input, init);
};
