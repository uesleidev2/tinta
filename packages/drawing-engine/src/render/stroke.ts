import type { Rect, StrokeOp } from '@tinta/shared';
import { BRUSHES } from './brushes/index.js';
import { parseColor } from './color.js';
import { compositeMask, recolorMasked } from './composite.js';
import { canvasRect, surfaceContext } from './context.js';
import { CoverageMask } from './mask.js';
import { hardStampSize, rasterizeHardStroke } from './pixel-line.js';
import { PointBuffer, smoothPolyline } from './points.js';
import { inflateRect, intersectRect, isEmptyRect, pixelRect, pointsBounds } from './rect.js';
import type { Context2D, RenderEnv, Surface } from './types.js';

const smoothed = new PointBuffer();

/** Conservative integer rect a stroke may paint, or null when it has no points. */
export function getStrokeBounds(op: StrokeOp): Rect | null {
  const bounds = pointsBounds(op.points);
  if (!bounds) return null;
  const reach = op.tool === 'brush' ? BRUSHES[op.brush].reach(op.size) : hardStampSize(op.size);
  return pixelRect(inflateRect(bounds, Math.ceil(reach) + 1));
}

/** Writes the stroke's coverage into `mask` (pure; no canvas). */
export function rasterizeStroke(mask: CoverageMask, op: StrokeOp): void {
  if (op.points.length < 2) return;
  if (op.tool !== 'brush') {
    rasterizeHardStroke(mask, op.points, op.size);
    return;
  }
  // Big brushes cover many pixels per segment; coarser flattening keeps cost ~linear in stroke length.
  smoothPolyline(op.points, smoothed, Math.max(2, op.size / 4));
  BRUSHES[op.brush].paint(mask, { points: smoothed.data, count: smoothed.count, size: op.size, seed: op.seed });
}

export function renderStroke(ctx: Context2D, op: StrokeOp, env: RenderEnv): void {
  const bounds = getStrokeBounds(op);
  if (!bounds) return;
  const region = intersectRect(bounds, canvasRect(ctx));
  if (isEmptyRect(region)) return;
  const mask = CoverageMask.acquire(region);
  rasterizeStroke(mask, op);
  if (op.replace) {
    const image = ctx.getImageData(mask.x, mask.y, mask.width, mask.height);
    if (recolorMasked(image.data, mask, parseColor(op.replace), parseColor(op.color), false)) ctx.putImageData(image, mask.x, mask.y);
    return;
  }
  const erase = op.erase === true;
  compositeMask(ctx, mask, parseColor(op.color), op.tool === 'eraser' ? 1 : op.opacity, env, erase ? 'destination-out' : 'source-over');
}

/** Draws what a color-eraser stroke would change on `source` (only the recolored pixels) onto ctx. */
export function renderColorErasePreview(ctx: Context2D, op: StrokeOp, source: Surface, env: RenderEnv): void {
  if (!op.replace) return;
  const bounds = getStrokeBounds(op);
  if (!bounds) return;
  const region = intersectRect(bounds, { x: 0, y: 0, width: source.width, height: source.height });
  if (isEmptyRect(region)) return;
  const mask = CoverageMask.acquire(region);
  rasterizeStroke(mask, op);
  const image = surfaceContext(source).getImageData(region.x, region.y, region.width, region.height);
  if (!recolorMasked(image.data, mask, parseColor(op.replace), parseColor(op.color), true)) return;
  const scratch = env.createSurface(region.width, region.height);
  surfaceContext(scratch).putImageData(image, 0, 0);
  ctx.drawImage(scratch, region.x, region.y);
}
