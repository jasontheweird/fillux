/**
 * Fillux, plugin window entry. Before the editor starts it needs two things the plugin window lacks:
 *  - answers to its server calls (bridge.ts, imported first);
 *  - a localStorage (storage.ts): the window's "null" origin makes the real one throw. The items kept last time come
 *    from figma.clientStorage through the main thread, then the editor is loaded (plugin-ui.ts).
 */
import "./bridge";
import { bootStorage } from "./boot-storage";

async function boot(): Promise<void> {
  await bootStorage();
  await import("./plugin-ui");
}

// the page stays blank until the plugin has dressed it (plugin.css), so the editor's own look never flashes by
void boot().finally(() => document.body.classList.add("booted"));
