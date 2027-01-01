import type { Gradient } from "../src/scene/gradient";
import type { Pattern } from "../src/scene/pattern";
import type { PatternUse } from "../src/model/pattern-ink";
import type { Mesh, Plane, V3 } from "../src/model/geom";
import type { ShapePath } from "./bezier";
import type { ImageInfo } from "./image-store";
import type { ProfileShape } from "./model";
import type { Paint } from "../src/scene/paint";
import type { Anim } from "../src/scene/choreo";

/** One object on its way out of the editor (exports.ts partsOf): a shape, or one copy of a repeated one. */
export type Part = { id?: number; on?: number; facing?: V3; name: string; mesh: Mesh; ghost?: boolean; layer: number; anims?: Anim[]; copy?: number; copies?: number; group?: number; frame?: [V3, V3, V3]; paint?: Paint; fill?: string; faceFills?: { n: V3; part?: string; fill: string; gradient?: Gradient; pattern?: Pattern }[];
  /** a flat shape drawn with curves (2D mode): exported as its Bézier path, not as faceted faces (filled-svg.ts) */
  curve?: { path: ShapePath; plane: Plane; strokeWidth?: number; strokeColor?: string };
  /** the stroke of a closed flat shape, or the outline around each side of a solid (the Fill box's Stroke swatch), world units */
  outline?: { color: string; width: number };
  /** a picture and the rectangle it fills (image-store.ts) */
  image?: { info: ImageInfo; shape: ProfileShape };
  /** its gradient fill (gradient.ts) */
  gradient?: Gradient;
  /** its pattern, or those of its sides, and where they are held (pattern-frames.ts) */
  patterns?: PatternUse };
