import type { Rect, StrokeOp } from '@tinta/shared';
import { BRUSHES } from './brushes/index.js';
import { parseColor } from './color.js';
import { compositeMask } from './composite.js';
import { canvasRect } from './context.js';
import { CoverageMask } from './mask.js';
import { hardStampSize, rasterizeHardStroke } from './pixel-line.js';
import { PointBuffer, smoothPolyline } from './points.js';
import { inflateRect, intersectRect, isEmptyRect, pixelRect, pointsBounds } from './rect.js';
import type { Context2D, RenderEnv } from './types.js';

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
  compositeMask(ctx, mask, parseColor(op.color), op.tool === 'eraser' ? 1 : op.opacity, env);
}
