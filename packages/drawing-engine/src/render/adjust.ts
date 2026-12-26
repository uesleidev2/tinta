import { ADJUST_PARAMS, type AdjustEffect, type AdjustOp, type Rect } from '@tinta/shared';
import { autoLevel, blackAndWhite, brightnessContrast, hueSaturation, invert, posterize, sepia } from './adjust-color.js';
import { addNoise, blurReach, emboss, gaussianBlur, pixelate, sharpen } from './adjust-filters.js';
import { canvasRect } from './context.js';
import type { PixelBuffer } from './flood-fill.js';
import { inflateRect, intersectRect, isEmptyRect, roundRect } from './rect.js';
import { polygonMask } from './region.js';
import type { Context2D } from './types.js';

/** Default parameters of an effect (from ADJUST_PARAMS). */
export function defaultAdjustParams(effect: AdjustEffect): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, range] of Object.entries(ADJUST_PARAMS[effect])) out[key] = range[2];
  return out;
}

/** How many pixels around the target an effect reads. */
export function adjustReach(effect: AdjustEffect, params: Record<string, number>): number {
  if (effect === 'gaussian-blur') return blurReach(params.radius ?? 0);
  if (effect === 'sharpen' || effect === 'emboss') return 1;
  return 0;
}

const p = (params: Record<string, number>, key: string): number => params[key] ?? 0;

/**
 * Applies an effect to `image` in place: pixels in `area` (image coordinates) whose flag in `inside` (row-major
 * over `area`, or null for all) is set. Pixels outside `area` are only read. (`originX`, `originY`) is the
 * document position of the image's top-left pixel; `seed` drives noise.
 */
export function applyAdjust(
  image: PixelBuffer,
  area: Rect,
  inside: Uint8Array | null,
  effect: AdjustEffect,
  params: Record<string, number>,
  seed: number,
  originX = 0,
  originY = 0,
): void {
  switch (effect) {
    case 'auto-level':
      return autoLevel(image, area, inside);
    case 'black-and-white':
      return blackAndWhite(image, area, inside);
    case 'brightness-contrast':
      return brightnessContrast(image, area, inside, p(params, 'brightness'), p(params, 'contrast'));
    case 'hue-saturation':
      return hueSaturation(image, area, inside, p(params, 'hue'), p(params, 'saturation'), p(params, 'lightness'));
    case 'invert':
      return invert(image, area, inside);
    case 'posterize':
      return posterize(image, area, inside, p(params, 'levels'));
    case 'sepia':
      return sepia(image, area, inside);
    case 'gaussian-blur':
      return gaussianBlur(image, area, inside, p(params, 'radius'));
    case 'sharpen':
      return sharpen(image, area, inside, p(params, 'amount'));
    case 'noise':
      return addNoise(image, area, inside, p(params, 'intensity'), p(params, 'saturation'), p(params, 'coverage'), seed);
    case 'pixelate':
      return pixelate(image, area, inside, p(params, 'size'), originX, originY);
    case 'emboss':
      return emboss(image, area, inside, p(params, 'angle'));
  }
}

/** The integer canvas area an adjust or gradient op writes, or null when it is outside the canvas. */
export function opArea(ctx: Context2D, rect: Rect): Rect | null {
  const area = intersectRect(roundRect(rect), canvasRect(ctx));
  return isEmptyRect(area) ? null : area;
}

/** Reads the pixels around the op area, runs the effect in TypeScript and writes back only the area. */
export function renderAdjust(ctx: Context2D, op: AdjustOp): void {
  const area = opArea(ctx, op.rect);
  if (!area) return;
  const read = intersectRect(inflateRect(area, adjustReach(op.effect, op.params)), canvasRect(ctx));
  const image = ctx.getImageData(read.x, read.y, read.width, read.height);
  const local = { x: area.x - read.x, y: area.y - read.y, width: area.width, height: area.height };
  const inside = op.mask ? polygonMask(op.mask, area) : null;
  applyAdjust(image, local, inside, op.effect, op.params, op.seed, read.x, read.y);
  ctx.putImageData(image, read.x, read.y, local.x, local.y, local.width, local.height);
}
