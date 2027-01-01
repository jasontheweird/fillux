![Fillux: draw vector shapes and turn them into 3D illustrations you can keep editing](assets/cover.png)

# Fillux

A Figma plugin for drawing vector shapes and turning them into flat, isometric 3D illustrations you can keep editing.

<p align="center">
  <img src="docs/images/still-life.png" width="48%" alt="A flat still life: a vase, a lamp, flowers and fruit, with sprayed gradients and patterns">
  <img src="docs/images/house.png" width="48%" alt="An isometric house cut open to show its two floors, with a garden">
</p>
<p align="center"><sub>Both pictures were drawn in Fillux.</sub></p>

<p align="center">
  <img src="docs/images/sound.png" width="48%" alt="A giant record as a stage, with a speaker, an amplifier, a drum, keys and a microphone on it">
  <img src="docs/images/desk.png" width="48%" alt="A design desk: brushes in a jar, a ruler, a fan of colour swatches, pencils, tape and a set square">
</p>
<p align="center"><sub>Style examples for the spray and pattern fills. These two were made with code, not drawn in Fillux.</sub></p>

Draw a shape, drag to give it thickness, shape it further, and colour each side on its own. Place it in Figma as clean
vector layers, and open it again whenever you want to change it.

![A square becomes a box, then a tapered solid, then gets a sprayed side](docs/images/steps.png)

## What it does

- **Vector tools you already know.** Pen, Curvature, Rectangle, Ellipse, Direct Selection, Pathfinder and Shape Builder, with the shortcuts illustrators use.
- **Flat shapes into solids.** Hold ⌘ and drag for thickness. Taper a side to a point, cut a side in two, merge solids, cut one out of another, repeat them in rows and circles.
- **Light on every side.** A solid gets its light and dark sides by itself. Give any side its own colour, gradient or pattern.
- **Spray gradients.** Colours that break up into grains, as from a spray can, drawn as real vector shapes.
- **Patterns.** Dots, stripes, squiggles, or your own from an SVG file or a Figma selection. They lean with each side and wrap round balls and cylinders.
- **Type, pictures and masks** that lie on the isometric floor or on any flat side of a solid.
- **Always editable.** The drawing is stored on its layers in your file, so *Edit in Fillux* brings back every shape and point.
- **Private.** No network requests, no account, nothing collected.

![The Fillux window with three solids: a dotted cylinder, a box with a pattern on its lid, and a sprayed box](docs/images/window.png)

## Install

**[⬇ Download Fillux](https://github.com/jasontheweird/fillux/releases/latest/download/fillux-plugin.zip)**

1. Unzip it, and move the `Fillux` folder somewhere it can stay, such as Documents.
2. In the [Figma desktop app](https://www.figma.com/downloads/), open any design file and choose **Plugins → Development → Import plugin from manifest…**
3. Pick `manifest.json` in that folder.

That's all. Run it any time from **Plugins → Development → Fillux**.

To update, download it again, replace the files in the folder, then close Fillux and open it again.

A one-click install will come with the Figma Community version, which is waiting for Figma's review.

<details>
<summary>Build it from the source instead</summary>

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/jasontheweird/fillux.git
cd fillux
npm install
npm run build
```

Then import the `manifest.json` in the `fillux` folder, as in step 2 above.

</details>

## Your first drawing

1. Press <kbd>M</kbd> and drag a rectangle.
2. Hold <kbd>⌘</kbd> and drag the shape up: it gets thickness.
3. Press <kbd>A</kbd>, click one side and pick a colour for it in the **Fill** box.
4. Press **Place in Figma**.
5. To change it later, select it in Figma and press **Edit in Fillux** in the right panel, then **Update in Figma**.

## Learn more

- **[Guide](docs/guide.md)**: every feature, step by step
- **[Shortcuts](docs/shortcuts.md)**: the whole list
- **[How it works](docs/architecture.md)**: for developers
- **[Contributing](CONTRIBUTING.md)** · **[Changelog](CHANGELOG.md)**

## Good to know

- You draw in the plugin's own window: Figma does not let plugins draw on its canvas.
- Changes you make by hand to a placed drawing, such as recolouring a layer or resizing the frame, are replaced the next time you press **Update in Figma**.
- Solids arrive in Figma as flat shapes with straight edges. Flat shapes keep their curves.
- Shortcuts are written for macOS. On Windows, use <kbd>Ctrl</kbd> where this says <kbd>⌘</kbd>, and <kbd>Alt</kbd> for <kbd>⌥</kbd>. Fillux has been tested on a Mac only.

## Licence

[MIT](LICENSE). Fillux began as a fork of hairline, © 2026 Lucas Marques, also under the MIT licence
([notice](LICENSE-hairline.txt)). It also includes [Paper.js](http://paperjs.org),
[paperjs-offset](https://github.com/glenzli/paperjs-offset), [polygon-clipping](https://github.com/mfogel/polygon-clipping),
[opentype.js](https://opentype.js.org) and [earcut](https://github.com/mapbox/earcut); their licences are part of every build.

Fillux is an independent project and is not made or endorsed by Figma.
