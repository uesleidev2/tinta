import type { FillOp } from '@tinta/shared';
import { parseColor } from './color.js';
import { floodFill } from './flood-fill.js';
import type { Context2D } from './types.js';

export function renderFill(ctx: Context2D, op: FillOp): void {
  const { width, height } = ctx.canvas;
  const x = Math.floor(op.x);
  const y = Math.floor(op.y);
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const [r, g, b] = parseColor(op.color);
  const alpha = Math.round(Math.max(0, Math.min(1, op.opacity)) * 255);
  const image = ctx.getImageData(0, 0, width, height);
  const changed = floodFill(image, x, y, [r, g, b, alpha], op.tolerance);
  if (changed) ctx.putImageData(image, 0, 0, changed.x, changed.y, changed.width, changed.height);
}
