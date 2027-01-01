import type { CornerTurn } from "./corner-turn";
import type { TextHandle, TextShape } from "./text-box";
import type { Plane, V2 } from "../src/model/geom";
import type { Bounds } from "./align";
import type { Box, Handle } from "./box-scale";
import type { MeshShape, ProfileShape, Shape } from "./model";
import type { Side } from "./push-pull";
import type { Rider } from "./riders";
import type { Repeat } from "./repeat";
import type { Corner } from "./screen-handles";
import type { Facing } from "./view-gizmo";
import type { MeshCorner } from "./mesh-corners";
import type { TaperStart } from "./taper";

/** What a press on the canvas started, carried until the pointer is let go (editor.ts pointer handlers). */
export type Drag =
  | { kind: "draw"; start: V2; plane: Plane; last: V2; others: Bounds[] }
  | { kind: "move"; start: V2; plane: Plane; from: Map<number, Shape>; hit: number; wasSelected: boolean; moved: boolean; box: Bounds; others: Bounds[] }
  | { kind: "thick"; start: V2; id: number; from: number; /** what lies on the side that moves (riders.ts) */ riders: Rider[] }
  | { kind: "taper"; t: TaperStart }
  | { kind: "radius"; id: number; corner: Corner }
  | { kind: "anchor"; id: number; index: number; from: V2[]; startPx: V2; from3: number; riders: Rider[] }
  | { kind: "push"; id: number; from: MeshShape["mesh"]; side: Side; start: V2; riders: Rider[] }
  | { kind: "scale"; id: number; from: ProfileShape["profile"]; path?: ProfileShape["path"]; box: Box; h: Handle; startPx: V2; from3: number; keepHeight?: boolean; riders: Rider[] }
  | { kind: "pan"; start: V2; from: V2 }
  | { kind: "respace"; id: number; stage: number; from: Repeat; startPx: V2; dir: V2 }
  | { kind: "cornerTurn"; t: CornerTurn }
  | { kind: "typebox"; from: TextShape; h: TextHandle["h"]; start: V2 }
  | { kind: "direct" }
  | { kind: "orbit"; start: V2; from: Facing }
  | { kind: "mark" }
  | { kind: "rotate" }
  | { kind: "meshRound"; id: number; corner: MeshCorner; keys: string[]; all: boolean }
  | { kind: "marquee"; start: V2; base: Set<number> }
  | { kind: "build"; start: V2; last: V2; path: V2[]; picked: Set<number>; erase: boolean; box: boolean };
