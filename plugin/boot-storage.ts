/** The window's localStorage, filled with what was kept last time (storage.ts), before the editor loads. */
import { toSandbox } from "./bridge";
import { applyChange, installStorage, memoryStorage, type StoredItems } from "./storage";

const STORAGE_WAIT_MS = 1500;   // never keep the editor from opening if the main thread does not answer

function storedItems(): Promise<StoredItems> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => { window.removeEventListener("message", onMessage); resolve({}); }, STORAGE_WAIT_MS);
    function onMessage(e: MessageEvent) {
      const m = (e.data as { pluginMessage?: { type?: string; items?: unknown } } | null)?.pluginMessage;
      if (m?.type !== "storage") return;
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(m.items && typeof m.items === "object" ? (m.items as StoredItems) : {});
    }
    window.addEventListener("message", onMessage);
    toSandbox({ type: "storage-get" });
  });
}

/** The editor's folded-panel memory (engine/editor/dock.ts). */
const DOCK_KEY = "fillux-dock";
/** First run: the side boxes start folded to icons, all but File (it holds Place in Figma). */
const DOCK_DEFAULT = { fillpanel: true, alignpanel: true, shapespanel: true, repeatpanel: true, layerspanel: true, filepanel: false };

export async function bootStorage(): Promise<void> {
  let items = await storedItems();
  if (!(DOCK_KEY in items)) items = { ...items, [DOCK_KEY]: JSON.stringify(DOCK_DEFAULT) };
  const store = memoryStorage(items, (c) => { items = applyChange(items, c); toSandbox({ type: "storage-set", items }); });
  installStorage(window, store);    // when refused, the editor's own try/catch keeps things for this visit only
}
