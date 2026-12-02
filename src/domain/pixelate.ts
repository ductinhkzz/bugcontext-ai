import type { RgbaImage } from "@/contracts";

export const MIN_PIXELATE_BLOCK_PX = 12;
export const SMALL_REDACT_THRESHOLD_PX = 24;

/**
 * Overwrites every pixel in `image` with an opaque solid RGBA color (no alpha blending).
 */
export function solidFillRgba(
  image: RgbaImage,
  rgba: readonly [number, number, number, number] = [11, 16, 32, 255],
): void {
  const { data } = image;
  const [r, g, b] = rgba;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
}

/**
 * Permanently pixelates `image` in place with block size >= 12 px and opaque alpha=255.
 * When either dimension is < 24 px, overwrites the entire region with a solid opaque fill.
 */
export function pixelateRgba(image: RgbaImage, blockSize = MIN_PIXELATE_BLOCK_PX): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) {
    return;
  }
  if (width < SMALL_REDACT_THRESHOLD_PX || height < SMALL_REDACT_THRESHOLD_PX) {
    solidFillRgba(image);
    return;
  }

  const block = Math.max(MIN_PIXELATE_BLOCK_PX, Math.floor(blockSize));
  for (let by = 0; by < height; by += block) {
    const bh = Math.min(block, height - by);
    for (let bx = 0; bx < width; bx += block) {
      const bw = Math.min(block, width - bx);
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      const count = bw * bh;

      for (let py = by; py < by + bh; py++) {
        for (let px = bx; px < bx + bw; px++) {
          const idx = (py * width + px) * 4;
          rSum += data[idx] ?? 0;
          gSum += data[idx + 1] ?? 0;
          bSum += data[idx + 2] ?? 0;
        }
      }

      const r = Math.round(rSum / count);
      const g = Math.round(gSum / count);
      const b = Math.round(bSum / count);

      for (let py = by; py < by + bh; py++) {
        for (let px = bx; px < bx + bw; px++) {
          const idx = (py * width + px) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
    }
  }
}
