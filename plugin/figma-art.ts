/**
 * Pictures and clipping masks on their way into Figma. An export draws them as SVG does; Figma's SVG
 * import is not asked to understand that. Before the import each picture becomes a plain path and each mask plain shapes
 * at the bottom of its group, under names of our own; after it the paths get an image fill laid as drawn (turned, scaled
 * or leaning in Iso) and the shapes are made Figma masks.
 */
type Matrix = [number, number, number, number, number, number];
export type Art = {
  svg: string;
  images: Array<{ key: string; name: string; id: string; url: string; m: Matrix }>;
  masks: Array<{ key: string; name: string }>;
  /** The drawing's top left corner in its own coordinates (the viewBox). */
  origin: [number, number];
};

export function forFigma(svg: string): Art {
  const images: Art["images"] = [], masks: Art["masks"] = [];
  const box = /viewBox="([-\d.e]+) ([-\d.e]+) /.exec(svg);
  const out = svg.replace(/ data-shape="\d+"/g, "")
    .replace(/<g data-image="([^"]+)" data-m="([^"]+)"><clipPath[\s\S]*?<\/clipPath><g [^>]*><image href="([^"]*)"[^>]*\/><\/g><path id="([^"]*)"( d="[^"]*") fill="none"([^>]*)\/><\/g>/g,
      (_all, id: string, m: string, url: string, name: string, d: string, rest: string) => {
        const key = `fv-image-${images.length + 1}`;
        images.push({ key, name, id, url, m: m.split(" ").map(Number) as Matrix });
        return `<path id="${key}"${d} fill="#D9D9D9"${rest}/>`;
      })
    .replace(/<g id="([^"]*)" data-group="\d+" data-mask="([^"]*)" clip-path="[^"]*"><clipPath id="[^"]*">([\s\S]*?)<\/clipPath>/g, (_all, group: string, name: string, inside: string) => {
      const key = `fv-mask-${masks.length + 1}`, paths = inside.replace(/ clip-rule="evenodd"/g, ' fill="#000000" fill-rule="evenodd"');
      masks.push({ key, name });
      return `<g id="${group}">` + (paths.split("<path").length === 2 ? paths.replace("<path", `<path id="${key}"`) : `<g id="${key}">${paths}</g>`);
    })
    .replace(/ data-group="\d+"/g, "");
  return { svg: out, images, masks, origin: box ? [Number(box[1]), Number(box[2])] : [0, 0] };
}

/**
 * Figma's image transform: from the layer's unit square to the picture's. `m` takes the picture's unit square to the
 * drawing; the layer lies at (x, y), w × h in it.
 */
export function imageTransform([a, b, c, d, e, f]: Matrix, x: number, y: number, w: number, h: number): Transform {
  const det = a * d - b * c || 1e-9, ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  const u = (px: number, py: number): [number, number] => [ia * (px - e) + ic * (py - f), ib * (px - e) + id * (py - f)];
  const [u0, v0] = u(x, y), [u1, v1] = u(x + w, y), [u2, v2] = u(x, y + h);
  return [[u1 - u0, u2 - u0, u0], [v1 - v0, v2 - v0, v0]];
}

/** Lays the pictures and turns on the masks in the imported frame; which of Figma's images each picture is. */
export function dress(frame: FrameNode, art: Art): Record<string, string> {
  const hashes: Record<string, string> = {}, at = (n: SceneNode): [number, number] => [n.absoluteTransform[0][2] - frame.absoluteTransform[0][2] + art.origin[0], n.absoluteTransform[1][2] - frame.absoluteTransform[1][2] + art.origin[1]];
  const find = (key: string) => frame.findOne((n) => n.name === key);
  for (const { key, name, id, url, m } of art.images) {
    const node = find(key);
    if (!node) continue;
    node.name = name;
    if (!("fills" in node) || !url) continue;
    hashes[id] ??= figma.createImage(figma.base64Decode(url.slice(url.indexOf(",") + 1))).hash;
    const [x, y] = at(node);
    node.fills = [{ type: "IMAGE", scaleMode: "CROP", imageHash: hashes[id], imageTransform: imageTransform(m, x, y, node.width, node.height) }];
  }
  for (const { key, name } of art.masks) {
    const node = find(key);
    if (!node) continue;
    node.name = name;
    if ("isMask" in node) node.isMask = true;
  }
  return hashes;
}

const IMAGES_KEY = "images";
type Holder = { getPluginData(key: string): string; setPluginData(key: string, value: string): void };
export const storeImages = (node: Holder, hashes: Record<string, string>): void => node.setPluginData(IMAGES_KEY, Object.keys(hashes).length ? JSON.stringify(hashes) : "");

const KINDS: Array<[number[], string]> = [[[0x89, 0x50], "png"], [[0xff, 0xd8], "jpeg"], [[0x47, 0x49], "gif"], [[0x52, 0x49], "webp"]];
/** The pictures of a stored drawing as data URLs, by id, out of Figma's image store. */
export async function storedImages(node: Holder): Promise<Record<string, string>> {
  const text = node.getPluginData(IMAGES_KEY), out: Record<string, string> = {};
  if (!text) return out;
  for (const [id, hash] of Object.entries(JSON.parse(text) as Record<string, string>)) {
    try {
      const bytes = await figma.getImageByHash(hash)?.getBytesAsync();
      if (bytes) out[id] = `data:image/${KINDS.find(([head]) => head.every((v, i) => bytes[i] === v))?.[1] ?? "png"};base64,${figma.base64Encode(bytes)}`;
    } catch { /* a picture Figma no longer has: its place shows empty in the window */ }
  }
  return out;
}
