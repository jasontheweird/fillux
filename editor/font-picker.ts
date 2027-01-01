/**
 * The Type box's font list. Opening it shows every font, at the one in use; typing narrows it; arrows and Enter, or a click, pick.
 */
const ROW = 26, ROWS_SEEN = 10;

/** The fonts whose name holds every word typed, those starting with it first. */
export function matching(fonts: readonly string[], typed: string): string[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean), start = words.join(" ");
  if (!words.length) return [...fonts];
  const hits = fonts.filter((f) => { const n = f.toLowerCase(); return words.every((w) => n.includes(w)); });
  const first = (f: string) => f.toLowerCase().startsWith(start);
  return [...hits.filter(first), ...hits.filter((f) => !first(f))];
}

export function fontPicker(input: HTMLInputElement, pick: (font: string) => void): { set: (fonts: readonly string[]) => void } {
  const pop = document.createElement("div"), tall = document.createElement("div");
  pop.className = "fontpop"; pop.hidden = true; pop.setAttribute("role", "listbox"); pop.setAttribute("aria-label", "Fonts");
  tall.className = "fontpop-all"; pop.append(tall); input.after(pop);
  input.setAttribute("role", "combobox"); input.setAttribute("aria-expanded", "false"); input.autocomplete = "off";
  let fonts: string[] = [], shown: string[] = [], at = -1, before = "", typed = false, loaded = false;

  /** Only the rows in view are made: a computer can have thousands of fonts. */
  function rows() {
    const from = Math.max(0, Math.floor(pop.scrollTop / ROW) - 2), to = Math.min(shown.length, from + ROWS_SEEN + 5);
    tall.style.height = `${Math.max(1, shown.length) * ROW}px`;
    tall.replaceChildren(...shown.slice(from, to).map((f, k) => {
      const i = from + k, d = document.createElement("div");
      d.textContent = f; d.title = f; d.dataset.font = f; d.style.top = `${i * ROW}px`;
      d.setAttribute("role", "option"); d.setAttribute("aria-selected", String(i === at));
      return d;
    }));
    if (!shown.length) tall.textContent = fonts.length ? "No font with that name" : loaded ? "No fonts: this page has no access to the computer's fonts" : "Loading fonts…";
  }
  function list() {
    shown = matching(fonts, typed ? input.value : "");
    at = typed ? (shown.length ? 0 : -1) : shown.indexOf(before);
    pop.scrollTop = 0; rows(); reveal();
  }
  function reveal() {
    if (at < 0) return;
    const y = at * ROW, h = ROW * ROWS_SEEN;
    if (y < pop.scrollTop || y + ROW > pop.scrollTop + h) pop.scrollTop = Math.max(0, y - h / 2);
    rows();
  }
  function open() {
    if (!pop.hidden) return;
    before = input.value; typed = false; pop.hidden = false; input.setAttribute("aria-expanded", "true"); input.select();
    const r = input.getBoundingClientRect();
    pop.classList.toggle("above", r.bottom + ROW * ROWS_SEEN + 12 > window.innerHeight && r.top > window.innerHeight / 2);
    list();
  }
  function close(font?: string) {
    if (pop.hidden) return;
    pop.hidden = true; input.setAttribute("aria-expanded", "false");
    input.value = font ?? before; input.blur();
    if (font && font !== before) pick(font);
  }
  input.addEventListener("focus", open);
  input.addEventListener("click", open);
  input.addEventListener("input", () => { if (pop.hidden) open(); typed = true; list(); });
  input.addEventListener("blur", () => close());
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = Math.max(0, Math.min(shown.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))); reveal(); }
    else if (e.key === "Enter") { e.preventDefault(); close(shown[at]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  });
  pop.addEventListener("scroll", rows);
  pop.addEventListener("pointerdown", (e) => e.preventDefault());              // the box keeps the focus, so the list stays open
  pop.addEventListener("click", (e) => { e.preventDefault(); const f = (e.target as HTMLElement).dataset.font; if (f) close(f); });
  return { set(all) { loaded = true; fonts = [...all].sort((a, b) => a.localeCompare(b)); if (!pop.hidden) list(); } };
}
