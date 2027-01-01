# How Fillux works

Fillux has two halves, as every Figma plugin does:

```
Figma's main thread (plugin/code.ts, host.ts)      The plugin window (plugin/ui.ts)
no page, can read and change the document          an ordinary web page, cannot see the document
        │                                                    │
        │  ── open: the stored drawing, fonts, a pattern ──▶  │  editor/  the drawing tool
        │  ◀── place: the finished SVG and its document ───   │  src/     geometry, light and fills
```

## Folders

| Folder | What is in it |
|---|---|
| `editor/` | The drawing tool: the page, the canvas, each tool and each box. `editor.ts` ties them together |
| `src/core/` | The camera: how a point in space lands on the screen |
| `src/model/` | Solids: meshes, which object is in front, the light on each side, patterns on surfaces |
| `src/scene/` | Paint: colours, gradients, sprays, patterns |
| `plugin/` | Everything that is about Figma |
| `test/` | Tests, run by Node's own test runner |

## From a drawing to Figma layers

1. The drawing is one plain object, a `Doc` (`editor/model.ts`). Every change makes a new one, which is what undo keeps.
2. `drawFilled` (`src/model/fill.ts`) turns it into flat shapes: it finds the sides that face the viewer, gives each its tone, and joins the facets of a round side into one shape.
3. `filledSvg` (`editor/filled-svg.ts`) writes them as an SVG, with the `Doc` inside its `<metadata>`.
4. In the main thread, `host.ts` takes the `Doc` out, gives the SVG to `figma.createNodeFromSvg`, and stores the `Doc` on the new layers (`doc-store.ts`, in pieces, because Figma limits the size of one entry).
5. **Edit in Fillux** reads it back.

Pictures and masks need care, because Figma's SVG import does not take them: `figma-art.ts` sends plain shapes and turns them into image fills and masks afterwards.

## Sprays and patterns

- **`src/scene/spray.ts`** makes the grains. Each grain's place comes from its number in a grid, never from chance, so a spray does not flicker when you change it. On the canvas the grains are clipped, which is quick; in an export they are really cut.
- **`src/scene/pattern.ts`** covers a flat region with marks. Marks that lie wholly inside keep their curves, and only those on the edge are cut.
- **`src/model/pattern-ink.ts`** lays a pattern on a side in that side's own directions, so it moves and turns with the solid.
- **`src/model/pattern-wrap.ts`** wraps it round curved sides: walls are unrolled flat, covered and rolled up again. A ball cannot be unrolled, so its two halves are mapped from their middles.
- **`src/scene/pattern-art.ts`** makes one clean repeat out of a user's drawing.

Both have a limit on how many shapes one side may hold, so that files stay light.

## The window has no storage and no server

Figma gives the window an origin of `null`, where `localStorage` throws. `plugin/storage.ts` stands in for it, and the main thread keeps the contents with `figma.clientStorage`. The editor's **Place** button sends a web request to `/api/place`, which `plugin/bridge.ts` answers inside the window. Nothing goes over the network: `manifest.json` allows no domains.

## Build

`npm run build` bundles the main thread into `dist/code.js`, and the editor, its page and its styles into the single file `dist/ui.html`.
