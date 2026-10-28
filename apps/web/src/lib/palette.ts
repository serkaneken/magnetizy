/**
 * Dominant colors of an image (a logo or an Instagram screenshot), computed in the browser.
 * The image never leaves the device. Near-white, near-black and grey pixels are skipped,
 * since backgrounds and text rarely carry the brand.
 */
export async function extractPalette(file: File, count = 6): Promise<string[]> {
  const bitmap = await createImageBitmap(file);
  const size = 96;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  ctx.drawImage(bitmap, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  // Bucket colors to 4 bits per channel, then rank buckets by how many pixels they hold
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 0];
    if (a < 200) continue;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max > 235 && min > 225) continue; // white
    if (max < 30) continue; // black
    if (max - min < 25) continue; // grey
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n++;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  }

  const hex = (v: number) => Math.round(v).toString(16).padStart(2, "0");
  const ranked = [...buckets.values()].sort((a, b) => b.n - a.n);
  const picked: { r: number; g: number; b: number }[] = [];
  for (const bucket of ranked) {
    const c = { r: bucket.r / bucket.n, g: bucket.g / bucket.n, b: bucket.b / bucket.n };
    // Skip shades too close to one already picked
    if (picked.some((p) => Math.abs(p.r - c.r) + Math.abs(p.g - c.g) + Math.abs(p.b - c.b) < 60)) continue;
    picked.push(c);
    if (picked.length === count) break;
  }
  return picked.map((c) => `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`);
}
