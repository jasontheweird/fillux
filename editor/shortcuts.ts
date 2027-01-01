/**
 * The keyboard sheet: a button at the bottom left opens a list of every shortcut and key combination
 * the editor answers to, grouped as the work goes. ? opens it too; Esc or the button closes it. Keep it in step with
 * the keydown handler in editor.ts, the camera (camera-view.ts), the rotate rings (rotate-ui.ts) and the Fill box
 * (fill-panel.ts). The Figma plugin rewrites its own rows (figma-plugin/src/plugin-ui.ts: Tab).
 */
type Row = [keys: string, what: string];
const SECTIONS: Array<[title: string, rows: Row[]]> = [
  ["Tools", [
    ["V", "Selection: pick and move shapes"],
    ["A", "Direct Selection: click a shape in a group or one side of a solid to pick it alone; click or box its points to move them"],
    ["M", "Rectangle (Shift: square, Alt: from the centre)"],
    ["L", "Ellipse (Shift: circle, Alt: from the centre)"],
    ["T", "Type: click and type, or drag out an area; click a text to edit it (V: double-click); Esc or a click outside ends"],
    ["Text: drag its box", "Scale the type (an area: its size); Shift keeps the proportions, Alt works from the middle"],
    ["Text area: ⌘ drag its box", "Scale the area and the type in it together"],
    ["⇧⌘O / right-click a text", "Create Outlines: one object per letter; V moves it, A edits its points"],
    ["Drop a picture file", "PNG, JPEG, GIF or WebP from the computer; it scales and turns like any shape"],
    ["⌃7 / ⌃⌥7", "Make / Release Clipping Mask: the top shape or text masks what is selected under it (also on right-click). ⌘ drag it: the mask gets thickness, the artwork stays on top"],
    ["⇧⌘O on an open path", "Outline Stroke: the stroke becomes a shape"],
    ["Gradient bar", "Fill box open: drag an end to turn it (Shift: 15° steps), the bar to move it, a stop along it; click the bar to add a stop"],
    ["Spray", "Fill box, Gradient: the colours break up into grains; Grain is how wide they are"],
    ["Pattern", "Fill box: dots, stripes or squiggles on a shape, or on one side picked with A; Marks and Background pick which colour you set; Wrapped or Flat is how it lies on round sides. + adds your own: the SVG file or Figma frame is one repeat; right-click takes it off the list"],
    ["E", "Taper: drag on a flat face toward its centre to shrink it, down to one point (a cylinder becomes a cone); drag on a tapered solid again to open it, back to its full size"],
    ["C", "Scissors: click a rounded side to cut it across, drag a line over any face; Alt-click a cut joins it. Double-click a rounded side starts it"],
    ["P", "Pen: click = corner, drag = curve, click the first anchor = close (drag on it: curve the last line), Enter = open path (a thin stroke, 1 px)"],
    ["Pointer on the Pen", "Curvature, Add / Delete / Convert Anchor, Line and Stroke open beside it"],
    ["Shift ~", "Curvature: click points, the curve runs through them; Alt-click = corner"],
    ["+ / −", "Add / delete an anchor on a selected path"],
    ["Shift C", "Anchor Point: corner ↔ smooth, drag = pull out handles"],
    ["\\", "Line Segment: click point after point; near a corner it takes it (top corners too)"],
    ["D", "2D mode: draw flat on the floor, seen from above (again: back to the 3D view)"],
    ["Line: Shift / click first point", "Straight along X, Y or Z / close the line"],
    ["Line: Enter, double-click, Esc", "Done (Backspace: take the last point back)"],
    ["Shift M", "Shape Builder (Alt: erase, Shift + drag: box)"],
    ["H", "Hand on / off"],
    ["Space (hold)", "Hand while held; tap: on / off"],
    ["Ball button", "Ball: drag a round solid (Shift: sphere, Alt: from the centre)"],
    ["Stroke button", "The selected shapes' line: grey, dashed, a colour or a gradient"],
  ]],
  ["Colour (Fill box)", [
    ["X", "Fill or Stroke in front: what the picker and the colours set"],
    ["Shift X", "Swap the fill and stroke colours"],
    ["⇄ / ∅", "Swap / no stroke"],
    ["Click a side of a selected solid", "The colour, gradient or pattern is that side's own (∅ takes it off, Esc: the whole object)"],
    ["Stroke … px", "Stroke width as Figma gets it; on a solid, an outline around each side seen"],
    ["I / Eyedropper button", "Click a face on the canvas to take its colour (Esc: cancel)"],
    ["+ / right-click a swatch", "Save the picked colour / remove a saved one"],
  ]],
  ["Paths (2D)", [
    ["A on a path", "Drag anchors and handles; Shift-click adds anchors; Delete removes them"],
    ["Alt + drag a handle", "Break it from its partner (corner)"],
    ["Shift + drag a handle", "Snap to 45°"],
    ["Pen: Alt on a point", "Drag: pull new handles out; click: corner (or smooth again)"],
    ["Pen: Alt on a handle / line", "Move that handle alone / bend the line"],
    ["Pen: Cmd", "Direct Selection while held: move points and handles; while drawing, ends the open path"],
    ["Pen: last point", "Click: drop its handle, the next line starts straight; drag: pull a new one"],
    ["Pen: Backspace", "Take the last anchor back"],
  ]],
  ["Select", [
    ["Click", "A shape, or its whole group"],
    ["Double-click", "One shape inside its group"],
    ["Shift click", "Add to / take from the selection"],
    ["Drag on empty", "Selection box (Shift: add)"],
    ["Click a selected shape", "Key object for Align (shapes picked one by one)"],
    ["⌘A / ⇧⌘A", "Select all / deselect"],
    ["Esc", "Deselect, leave what is going on"],
  ]],
  ["Edit", [
    ["⌘Z / ⇧⌘Z", "Undo / redo (⌘Y: redo too)"],
    ["⌘C ⌘X ⌘V", "Copy, cut, paste (⇧⌘V: in place)"],
    ["⌘F / ⌘B", "Paste in front / at back"],
    ["Alt drag", "Duplicate"],
    ["Delete / Backspace", "Delete the selection (Direct Selection: the points)"],
    ["Arrows", "Nudge 1 (Shift: 10)"],
    ["⌘ drag a shape", "Thickness"],
    ["Click a solid's face", "That face's corners round (boxes and cut / merged solids)"],
    ["Drag a round dot", "Round every corner of that face alike (A: just the picked corners)"],
    ["A on a cut / merged solid", "Pick its corners (click, Shift, box), then drag a dot: rounds just those"],
    ["⌘G / ⇧⌘G", "Group / ungroup"],
    ["⌘] ⌘[", "Bring forward / send backward (Shift: to front / back)"],
    ["⌃4", "Pathfinder again"],
    ["↑ / ↓", "Repeat: one copy more / less"],
    ["Drop an .svg file", "Its filled shapes become flat shapes there"],
  ]],
  ["Rotate", [
    ["Drag just outside a corner", "Turn the shape in its plane (Shift: 15° steps)"],
    ["R or the rotate button", "Rotate on / off: rings round the selection, the Rotate box at the left"],
    ["Rotate box", "X, Y, Z: type or slide (±180°); Reset: back to the start"],
    ["Drag on the object", "Turn it freely (inside the rings)"],
    ["Drag a ring", "Turn about X (red), Y (green) or Z (blue)"],
    ["Shift drag", "Trackball: turn freely from anywhere"],
    ["⌘ while turning", "15° steps"],
    ["X / Y / Z while turning", "Switch the axis"],
    ["R / Esc", "Done rotating"],
  ]],
  ["View", [
    ["1 2 3 4", "2D, Iso 30°, Front, Side"],
    ["Shift drag (hand)", "Turn the view in 3D"],
    ["⌘+ / ⌘−", "Zoom in / out (or the wheel)"],
    ["⌃1", "100%"],
    ["⌥⌘0", "Fit everything"],
    ["⌘'", "Grid on / off"],
    ["⇧⌘'", "Snap to grid on / off"],
    ["⌘U", "Smart Guides on / off"],
    ["Shift F7", "Align panel open / shut"],
  ]],
  ["Camera", [
    ["Tab (hold)", "Look through the camera, panels hidden"],
    ["Shift Tab", "Shrink every open box to its icon; again: open them all"],
    ["Camera button", "Look through the camera"],
    ["Camera: wheel / drag", "Zoom / move the frame (kept for export)"],
    ["Camera: double-click", "Fit the frame to the figure again"],
    ["?", "This sheet"],
  ]],
];


export function shortcutSheet() {
  const button = document.getElementById("keysbtn") as HTMLButtonElement, sheet = document.getElementById("keysheet")!;
  sheet.replaceChildren(...SECTIONS.map(([title, rows]) => {
    const sec = document.createElement("section"), h = document.createElement("h3"), dl = document.createElement("dl");
    h.textContent = title;
    for (const [keys, what] of rows) {
      const dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = keys; dd.textContent = what; dl.append(dt, dd);
    }
    sec.append(h, dl);
    return sec;
  }));
  const show = (on: boolean) => { sheet.classList.toggle("on", on); button.setAttribute("aria-expanded", String(on)); };
  button.addEventListener("click", () => show(!sheet.classList.contains("on")));
  window.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
    if (e.key === "?") { show(!sheet.classList.contains("on")); return; }
    if (e.key === "Escape" && sheet.classList.contains("on")) show(false);
  });
  return { isOpen: () => sheet.classList.contains("on") };
}
