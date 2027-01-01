# Guide to Fillux

Shortcuts are for macOS. On Windows, use Ctrl for ⌘ and Alt for ⌥.

- [The window](#the-window)
- [Draw flat shapes](#draw-flat-shapes)
- [Turn a shape into a solid](#turn-a-shape-into-a-solid)
- [Shape a solid further](#shape-a-solid-further)
- [Colour](#colour)
- [Spray gradients](#spray-gradients)
- [Patterns](#patterns)
- [Type](#type)
- [Pictures and masks](#pictures-and-masks)
- [Draw on a side](#draw-on-a-side)
- [Arrange, align and repeat](#arrange-align-and-repeat)
- [Turn objects and the view](#turn-objects-and-the-view)
- [Place in Figma and edit again](#place-in-figma-and-edit-again)
- [Troubleshooting](#troubleshooting)

## The window

![The Fillux window](images/window.png)

- **Left:** the tools. Rest the pointer on the Pen to open its other tools.
- **Right:** the boxes. Click an icon to open a box and – to fold it. <kbd>Tab</kbd> opens them all; press it again to fold all but File.
- **Top left:** the cube shows which way you are looking. Click one of its faces to look straight at it.
- **Edges:** drag the left, right or bottom edge, or a bottom corner, to resize the window.
- **– at the top right** folds Fillux to a small bar and keeps it running, so it opens again at once.
- **The keyboard button at the bottom left** lists every shortcut, as does <kbd>?</kbd>.

Press <kbd>1</kbd> for 2D, <kbd>2</kbd> for Iso 30°, <kbd>3</kbd> for Front and <kbd>4</kbd> for Side.

## Draw flat shapes

| Tool | Key | How |
|---|---|---|
| Rectangle | <kbd>M</kbd> | Drag. Shift: a square. Alt: from the centre |
| Ellipse | <kbd>L</kbd> | Drag. Shift: a circle. Alt: from the centre |
| Pen | <kbd>P</kbd> | Click for a corner, drag for a curve, click the first point to close |
| Curvature | <kbd>⇧ ~</kbd> | Click points and the curve runs through them. Alt-click: a corner |
| Line Segment | <kbd>&#92;</kbd> | Click point after point |
| Ball | toolbar | Drag a round solid. Shift: a perfect ball |

Press <kbd>Enter</kbd> while using the Pen to leave the path open: it stays a line, and arrives in Figma as a real stroke.

**Change a path:** press <kbd>A</kbd> and drag its points and handles. <kbd>+</kbd> and <kbd>−</kbd> add and delete points, and <kbd>⇧ C</kbd> turns a corner into a curve or back.

**Combine shapes:** select two or more and use the Pathfinder buttons (Unite, Minus, Intersect, Exclude, Divide), or press <kbd>⇧ M</kbd> for the Shape Builder and drag across the parts you want to join. Alt-click a part to erase it.

**Bring in artwork:** drop an `.svg` file on the canvas. Its filled shapes become shapes you can edit.

## Turn a shape into a solid

1. Press <kbd>V</kbd> and select a shape.
2. Hold <kbd>⌘</kbd> and drag it. The further you drag, the thicker it gets.

The light is added for you: the lid keeps your colour, the left side is darker and the right side darker still. It works on text as well.

## Shape a solid further

![Four steps: a square, a box, a tapered box, one side sprayed](images/steps.png)

- **Taper:** press <kbd>E</kbd> and drag on a flat side toward its middle. Go all the way for a point: a cylinder becomes a cone. Drag the other way to open it again.
- **Round the corners:** click a flat side of a box, then drag one of the round dots.
- **Cut a side in two:** press <kbd>C</kbd> and drag a line across a side, or click a round one. Each part then takes its own colour. Alt-click a cut to join the parts again.
- **Merge and cut solids:** select two that overlap and press Unite or Minus. A solid made this way is a new object, so add its patterns and side colours afterwards.

## Colour

Everything is in the **Fill** box.

- **Fill and Stroke:** the two overlapping swatches pick what you are colouring. <kbd>X</kbd> switches between them and <kbd>⇧ X</kbd> swaps their colours.
- **One side only:** press <kbd>A</kbd>, click a side of a solid, and pick a colour. **∅** takes that side's own colour off, and <kbd>Esc</kbd> goes back to the whole object.
- **Outline:** give a solid a stroke and every side you see is outlined.
- **Save a colour:** press **+** next to the hex code. Right-click a saved colour to remove it.
- **Eyedropper:** press <kbd>I</kbd> and click a side to take its colour.

**Gradients:** press **Gradient**. Click the bar to add a colour, drag the stops to move them, and − to delete one. You can also steer it on the object: drag either end of the line to turn it, or drag the line to move it.

## Spray gradients

A spray breaks a gradient up into grains instead of blending it smoothly.

1. In the Fill box, press **Gradient** and choose your colours.
2. Press **Spray**.
3. Set **Grain** to make the grains finer or coarser.

The grains are real vector shapes in Figma. To keep files light, one side holds about 6,000 of them at most. On a very large side they are drawn bigger, and Fillux tells you so.

## Patterns

![Three ways to fill a solid: a pattern all over, a pattern on one side, a spray](images/fills.png)

1. In the Fill box, press **Pattern** and choose dots, stripes or squiggles.
2. Press **Marks** or **Background**, then pick a colour for it.
3. Set the **Size** and the **Angle**.

To put a pattern on one side only, pick that side first with <kbd>A</kbd>.

**Wrapped or Flat** decides how a pattern lies on balls, cylinders and cones:

![The same ball with a flat and with a wrapped pattern](images/wrap.png)

- **Flat** (left): the marks lie as in a print.
- **Wrapped** (right): the marks go round with the surface and turn with the object.

Some curved shapes made by merging or cutting cannot be wrapped and stay flat. If you turn a wrapped ball far round, you may see marks cut where its two halves meet.

### Use your own pattern

- **+ Figma selection:** select one frame, group or shape in Figma, then press it.
- **+ SVG file:** pick a file from your computer.

Your drawing is one repeat, and **Size** sets how wide that repeat is. Your last six patterns stay in the box; right-click one to remove it.

What makes a good repeat:

| | |
|---|---|
| **Crop** | Make the frame or artboard exactly one repeat |
| **Edges** | A shape that crosses an edge needs its other half at the opposite edge. Fillux joins them |
| **Background** | A shape that covers the whole frame becomes the Background colour |
| **One colour** | You can recolour it in Fillux. With several colours, the pattern keeps its own |
| **Left out** | Pictures, masks, live text in SVG files, symbols (`<use>`) and SVG's own `<pattern>` |
| **Simplified** | A gradient becomes its first colour; transparency is ignored |
| **Limits** | 2 MB, 600 shapes, about 4,000 points, and no longer than 20 to 1 |

## Type

1. Press <kbd>T</kbd> and click to type, or drag out an area.
2. Choose the font and size in the Type box. The fonts are the ones Figma offers you.
3. <kbd>Esc</kbd> or a click outside finishes.

Double-click a text to change its words. Drag its box to scale it. Hold <kbd>⌘</kbd> and drag to give it thickness. To work on the letters as shapes, right-click it and choose **Create Outlines** (<kbd>⇧⌘O</kbd>).

## Pictures and masks

- **Add a picture:** drop a PNG, JPEG, GIF or WebP file on the canvas.
- **Mask:** put a shape or a text over what you want to mask, select them all and press <kbd>⌃7</kbd>. <kbd>⌃⌥7</kbd> releases it.
- **Give a mask thickness:** hold <kbd>⌘</kbd> and drag it. The artwork stays on top, like the face of a coin.

## Draw on a side

Double-click a flat side of a solid. The view turns to face it, and what you draw sticks to the solid. Press <kbd>Esc</kbd> when you are done.

## Arrange, align and repeat

- **Group:** <kbd>⌘G</kbd>, and <kbd>⇧⌘G</kbd> to ungroup. Double-click to select one shape inside a group.
- **Order:** <kbd>⌘]</kbd> and <kbd>⌘[</kbd>. Add Shift for all the way to the front or back.
- **Align:** select shapes and use the Align box (<kbd>⇧F7</kbd>). Click one of them again to make it the one the others line up with.
- **Repeat:** use the Repeat box to make a row along X, Y or Z, or a circle. You can use several at once. **Expand** turns the copies into separate shapes.
- **Layers:** the Layers box lists everything; rename, hide, lock and reorder there.
- **Nudge:** the arrow keys move by 1, with Shift by 10.

## Turn objects and the view

- **Turn an object:** press <kbd>R</kbd>. Drag a ring, drag on the object itself, or type exact angles in the Rotate box.
- **Turn the view:** hold <kbd>Space</kbd> and <kbd>Shift</kbd>, and drag. Press <kbd>2</kbd> to go back to Iso.
- **Move the view:** hold <kbd>Space</kbd> and drag. Scroll to zoom. <kbd>⌥⌘0</kbd> fits everything.

## Place in Figma and edit again

**Place in Figma** adds the drawing as you see it in the window, so turn the view first if you want another angle. Each object is a group, with one layer per side.

To change it, select the drawing or any layer in it and press **Edit in Fillux** in Figma's right panel. Then press **Update in Figma**: it stays in the same place and the same layer order. An object you have moved out of the drawing's frame can be edited on its own.

**New** starts an empty drawing and leaves the placed one alone.

## Troubleshooting

**Only one side changes colour.** You clicked an object that was already selected, which picks one side. Press <kbd>Esc</kbd>, then click the object once.

**My changes in Figma disappeared.** Updating replaces the placed drawing. Make lasting changes in Fillux.

**A font is missing.** Fillux shows the fonts Figma has. Install the font, restart Figma and open Fillux again.

**Figma feels slow.** Raise **Grain** on sprays and **Size** on patterns, so that there are fewer shapes.

Still stuck? [Open an issue](https://github.com/jasontheweird/fillux/issues).
