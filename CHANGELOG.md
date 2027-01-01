# Changelog

## 1.1.1 (2027-01-01)

### Security
- A drawing file made for the purpose could run code inside the Fillux window when it was opened. Gradients and patterns in an opened file are now rebuilt from their checked values, and only numbers and colours are written into the page. Please update if you open drawings from other people.

## 1.1.0 (2027-01-01)

First version in this repository.

### Added
- **Spray gradients:** colours that break up into vector grains, with a grain size.
- **Patterns:** dots, stripes and squiggles on a whole object or on one side.
- **Your own patterns** from an SVG file or a Figma selection.
- **Wrapped patterns** on balls, cylinders and cones, or flat if you prefer.
- The window can be resized from its left, right and bottom edges and both bottom corners.

### Fixed
- Resizing the window keeps up with fast drags.

## 1.0.0

The version sent to Figma Community: vector tools, solids, taper, scissors, gradients, type, pictures, masks and editing of placed drawings.
