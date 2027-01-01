/** A small right-click menu at a point of the window; it goes at a pick, a press elsewhere, Esc or a lost window. */
export type MenuItem = { label: string; keys?: string; run: () => void };

let close: (() => void) | null = null;
export function contextMenu(x: number, y: number, items: readonly MenuItem[]): void {
  close?.();
  const menu = document.createElement("div");
  menu.className = "ctxmenu"; menu.setAttribute("role", "menu");
  menu.append(...items.map((it) => {
    const b = document.createElement("button"), keys = document.createElement("span");
    b.setAttribute("role", "menuitem"); b.textContent = it.label; keys.textContent = it.keys ?? ""; b.append(keys);
    b.addEventListener("click", () => { close?.(); it.run(); });
    return b;
  }));
  document.body.append(menu);
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4))}px`;
  const away = (e: Event) => { if (!(e.target instanceof Node && menu.contains(e.target))) close?.(); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); close?.(); } };
  close = () => {
    menu.remove(); close = null;
    window.removeEventListener("pointerdown", away, true); window.removeEventListener("blur", away); window.removeEventListener("keydown", key, true);
  };
  window.addEventListener("pointerdown", away, true); window.addEventListener("blur", away); window.addEventListener("keydown", key, true);
  menu.querySelector("button")?.focus({ preventScroll: true });
}
