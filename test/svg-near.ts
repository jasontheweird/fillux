/** An exported SVG taken apart for comparing two pictures: the fills in order, the view box and every path number. */
export function withoutNumbers(svg: string): { fills: string; box: number[]; numbers: number[] } {
  const body = svg.replace(/<metadata[\s\S]*?<\/metadata>/, ""), nums = (t: string) => (t.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  return { fills: [...body.matchAll(/ fill="([^"]+)"/g)].map((m) => m[1]).join(" "), box: nums(/viewBox="([^"]+)"/.exec(body)![1]).map((n) => Math.round(n * 10) / 10),
    numbers: [...body.matchAll(/ d="([^"]+)"/g)].flatMap((m) => nums(m[1])) };
}
