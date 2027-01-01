/**
 * A stand-in for the browser's localStorage in the plugin window. Figma loads the window with a "null" origin, where
 * merely reading `localStorage` throws; the editor keeps small things there (saved Fill colours, folded panels). This
 * store holds them in memory and reports every change, so the plugin can keep them in figma.clientStorage (5 MB per
 * plugin, on this computer) and hand them back the next time the window opens.
 */
export type StoredItems = Record<string, string>;
export type StorageChange = { key: string; value: string | null };

export function memoryStorage(initial: StoredItems, onChange: (c: StorageChange) => void): Storage {
  const items = new Map<string, string>(Object.entries(initial).filter(([, v]) => typeof v === "string"));
  const store: Storage = {
    get length() { return items.size; },
    key: (i: number) => Array.from(items.keys())[i] ?? null,
    getItem: (k: string) => items.get(String(k)) ?? null,
    setItem: (k: string, v: string) => { items.set(String(k), String(v)); onChange({ key: String(k), value: String(v) }); },
    removeItem: (k: string) => { if (items.delete(String(k))) onChange({ key: String(k), value: null }); },
    clear: () => { for (const k of Array.from(items.keys())) store.removeItem(k); },
  };
  return store;
}

/** The stored items with one change applied (a new object; the old one is left as it was). */
export function applyChange(items: StoredItems, c: StorageChange): StoredItems {
  const { [c.key]: _old, ...rest } = items;
  return c.value === null ? rest : { ...rest, [c.key]: c.value };
}

/** Puts the store where the editor looks for it (window.localStorage). False when the page will not take it. */
export function installStorage(win: Window, store: Storage): boolean {
  try {
    Object.defineProperty(win, "localStorage", { value: store, configurable: true, writable: false });
    return win.localStorage === store;
  } catch { return false; }
}
