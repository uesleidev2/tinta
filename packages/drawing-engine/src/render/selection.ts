import type { SelectionOp } from '@tinta/shared';
import { parseColor } from './color.js';
import { surfaceContext } from './context.js';
import { keyOutColor } from './image.js';
import { fillRegion, polygonMask } from './region.js';
import { isEmptyRect, roundRect } from './rect.js';
import { placementMatrix } from './transform.js';
import type { Context2D, RenderEnv } from './types.js';

/** Clears alpha of pixels outside the inside-flags mask (both row-major over the same rect). */
export function clearOutside(data: Uint8ClampedArray, inside: Uint8Array): void {
  for (let p = 0; p < inside.length; p++) if (!inside[p]) data[p * 4 + 3] = 0;
}

export function renderSelection(ctx: Context2D, op: SelectionOp, env: RenderEnv): void {
  const source = roundRect(op.source);
  if (isEmptyRect(source)) return;
  const lifted = env.createSurface(source.width, source.height);
  const lctx = surfaceContext(lifted);
  lctx.drawImage(ctx.canvas, -source.x, -source.y);
  if (op.mask || op.transparentColor) {
    const image = lctx.getImageData(0, 0, source.width, source.height);
    if (op.mask) clearOutside(image.data, polygonMask(op.mask, source));
    if (op.transparentColor) keyOutColor(image.data, parseColor(op.transparentColor));
    lctx.putImageData(image, 0, 0);
  }
  if (op.clearSource) fillRegion(ctx, source, op.mask, null);
  else if (op.vacateColor) fillRegion(ctx, source, op.mask, op.vacateColor);
  const target = roundRect(op.target);
  if (isEmptyRect(target)) return;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = false;
  ctx.transform(...placementMatrix(source.width, source.height, target, op.rotation, op.flipX, op.flipY));
  ctx.drawImage(lifted, 0, 0);
  ctx.restore();
}
