import type { Rect } from '@tinta/shared';
import type { Rgb } from './color.js';
import { canvasRect, surfaceContext } from './context.js';
import type { CoverageMask } from './mask.js';
import { intersectRect, isEmptyRect, pixelRect } from './rect.js';
import type { Context2D, RenderEnv } from './types.js';

/** Writes `color` with alpha = coverage * opacity into an RGBA buffer the size of the mask. */
export function writeMaskPixels(out: Uint8ClampedArray, mask: CoverageMask, color: Rgb, opacity: number): void {
  const [r, g, b] = color;
  const data = mask.data;
  const scale = Math.max(0, Math.min(1, opacity)) * 255;
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    out[j] = r;
    out[j + 1] = g;
    out[j + 2] = b;
    out[j + 3] = Math.round((data[i] as number) * scale);
  }
}

/** Paints the mask in `color` over ctx in a single composite (source-over, or destination-out to erase). */
export function compositeMask(
  ctx: Context2D,
  mask: CoverageMask,
  color: Rgb,
  opacity: number,
  env: RenderEnv,
  operation: GlobalCompositeOperation = 'source-over',
): void {
  if (mask.width <= 0 || mask.height <= 0 || opacity <= 0) return;
  const scratch = env.createSurface(mask.width, mask.height);
  const sctx = surfaceContext(scratch);
  const image = sctx.createImageData(mask.width, mask.height);
  writeMaskPixels(image.data, mask, color, opacity);
  sctx.putImageData(image, 0, 0);
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = operation;
  ctx.drawImage(scratch, mask.x, mask.y);
  ctx.restore();
}

/**
 * Paint's color eraser: pixels under the mask that are exactly `from` (opaque) become `to`. Other pixels are left
 * alone, or made transparent when `clearOthers` is set (for drawing a preview over the original).
 */
export function recolorMasked(pixels: Uint8ClampedArray, mask: CoverageMask, from: Rgb, to: Rgb, clearOthers: boolean): boolean {
  const data = mask.data;
  let changed = false;
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    if ((data[i] as number) > 0 && pixels[j] === from[0] && pixels[j + 1] === from[1] && pixels[j + 2] === from[2] && pixels[j + 3] === 255) {
      pixels[j] = to[0];
      pixels[j + 1] = to[1];
      pixels[j + 2] = to[2];
      changed = true;
    } else if (clearOthers) {
      pixels[j + 3] = 0;
    }
  }
  return changed;
}

/**
 * Runs `draw` at full alpha, then applies `opacity` once to the result, so overlapping parts of one op
 * (fill + outline, text + background) do not blend twice.
 */
export function drawWithOpacity(
  ctx: Context2D,
  env: RenderEnv,
  bounds: Rect,
  opacity: number,
  draw: (target: Context2D) => void,
): void {
  if (opacity <= 0) return;
  if (opacity >= 1) {
    ctx.save();
    draw(ctx);
    ctx.restore();
    return;
  }
  const region = intersectRect(pixelRect(bounds), canvasRect(ctx));
  if (isEmptyRect(region)) return;
  const scratch = env.createSurface(region.width, region.height);
  const sctx = surfaceContext(scratch);
  sctx.translate(-region.x, -region.y);
  draw(sctx);
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(scratch, region.x, region.y);
  ctx.restore();
}
