/**
 * Undo and redo (⌘Z, ⇧⌘Z or ⌘Y): the document as it was before each step, up to LIMIT steps back. A step that ends
 * with nothing changed (a click on a shape, a drag that went nowhere) is taken back by `settle`, and the redo steps it
 * cleared come back with it, so Redo still works after a click.
 */
const LIMIT = 100;

export function history(now: () => string, restore: (state: string) => void) {
  const undo: string[] = [], redo: string[] = [];
  let cleared: string[] = [];
  /** Before a step: the document as it is now goes on the undo list (and the redo list is set aside). */
  const snapshot = () => { undo.push(now()); if (undo.length > LIMIT) undo.shift(); cleared = redo.splice(0); };
  /** After a step: if it changed nothing, it is not a step. */
  const settle = () => { if (undo.length && undo[undo.length - 1] === now()) { undo.pop(); redo.push(...cleared); } cleared = []; };
  /** One step back (undo) or forward again (redo). */
  const step = (back: boolean) => {
    const from = back ? undo : redo, to = back ? redo : undo, s = from.pop();
    if (s === undefined) return;
    to.push(now()); restore(s);
  };
  return { snapshot, settle, step };
}
