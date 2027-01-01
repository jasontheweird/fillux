import type { Projector } from "../src/core/iso";
import type { V2 } from "../src/model/geom";
import { expandRepeat } from "./repeat-expand";
import { planePoint, type ProfileShape, type Shape } from "./model";

/**
 * Pictures dropped on the canvas. A picture is a flat rectangle with `image`: the picture's id and
 * size. The pixels are kept here, out of the document, so undo, copies and the file stay small; an export carries them,
 * and whoever opens a document hands them back (the Figma plugin from Figma's own image store, an SVG from itself).
 */
export type ImageInfo = { id: string; w: number; h: number; /** which way it reads on its plane, as a text's axes */ axes?: [number, number] };
export type ImageShape = ProfileShape & { image: ImageInfo };
export const isImage = (s: Shape | undefined | null): s is ImageShape => !!s && s.kind === "profile" && !!s.image;

const pixels = new Map<string, string>();
/** A picture's data URL, when this page has it. */
export const imageUrl = (id: string): string | undefined => pixels.get(id);
export const keepImage = (id: string, url: string): void => { if (/^data:image\/(png|jpe?g|gif|webp);base64,/.test(url)) pixels.set(id, url); };
/** The pictures an export carries (filled-svg.ts). */
export function keepImagesOf(svg: string): void { for (const m of svg.matchAll(/<g data-image="([^"]+)"[^>]*>[\s\S]*?href="(data:[^"]+)"/g)) keepImage(m[1], m[2]); }

/** An id from the picture itself, so the same file dropped twice is kept once. */
export function idOf(url: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < url.length; i++) { const c = url.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return `im-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${url.length.toString(36)}`;
}

/** Figma takes PNG, JPEG and GIF up to this many pixels a side. */
const MAX_SIDE = 4096, MAX_BYTES = 60e6;
export const imageFiles = (list: FileList | null | undefined): File[] => Array.from(list ?? []).filter((f) => (/^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(f.name)) && !/svg/i.test(f.type + f.name.slice(-4)));
/** Reads a picture file and keeps its pixels; larger ones are brought down to `maxSide` px. */
export async function readImage(file: File, maxSide = MAX_SIDE): Promise<ImageInfo> {
  if (file.size > MAX_BYTES) throw new Error("it is larger than 60 MB");
  const raw = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error("the file cannot be read")); r.readAsDataURL(file); });
  const img = new Image();
  img.src = raw;
  try { await img.decode(); } catch { throw new Error("this kind of picture cannot be opened here (use PNG, JPEG, GIF or WebP)"); }
  const w0 = img.naturalWidth, h0 = img.naturalHeight, k = Math.min(1, maxSide / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  if (!w0 || !h0) throw new Error("the picture has no size");
  let url = raw;
  if (k < 1 || !/^data:image\/(png|jpeg|gif);/.test(raw)) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    url = /^data:image\/jpeg;/.test(raw) ? c.toDataURL("image/jpeg", 0.92) : c.toDataURL("image/png");
  }
  const id = idOf(url);
  keepImage(id, url);
  return { id, w, h };
}

/** Where a picture lies on screen, copy by copy: its outline, and the matrix that takes its unit square (x right, y down) there. */
export type ImagePlace = { d: string; m: [number, number, number, number, number, number] };
export function placesOf(s: ImageShape, P: Projector): ImagePlace[] {
  let n = 0;
  return expandRepeat(s, () => --n).flatMap((c) => (c.kind === "profile" ? [placeOf(c, s.image, P)] : []));
}
export function placeOf(s: ProfileShape, image: ImageInfo, P: Projector): ImagePlace {
  const ring = s.profile.outer, xs = ring.map((q) => q[0]), ys = ring.map((q) => q[1]), [a, b] = image.axes ?? [1, 1];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), at = (q: V2) => P(...planePoint(s.plane, q)).slice(0, 2) as V2;
  const l = a > 0 ? x0 : x1, r = a > 0 ? x1 : x0, t = b > 0 ? y1 : y0, f = b > 0 ? y0 : y1, o = at([l, t]), right = at([r, t]), down = at([l, f]);
  return { d: "M" + ring.map((q) => at(q).map((v) => Math.round(v * 100) / 100).join(" ")).join("L") + "Z", m: [right[0] - o[0], right[1] - o[1], down[0] - o[0], down[1] - o[1], o[0], o[1]] };
}
