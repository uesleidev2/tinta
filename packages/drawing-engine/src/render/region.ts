import type { Color, EraseRegionOp, Rect } from '@tinta/shared';
import { canvasRect } from './context.js';
import { intersectRect, isEmptyRect, roundRect } from './rect.js';
import type { Context2D } from './types.js';

let crossings = new Float64Array(64);

/**
 * Aliased even-odd scanline fill of a polygon (flat [x, y, ...]): a pixel is inside when its center is.
 * Calls `visit(y, x0, x1)` for each covered half-open span [x0, x1), clipped to `clip` (integer rect).
 */
export function polygonSpans(
  points: readonly number[],
  clip: Rect,
  visit: (y: number, x0: number, x1: number) => void,
): void {
  const n = points.length >> 1;
  if (n < 3) return;
  if (crossings.length < n) crossings = new Float64Array(n * 2);
  const right = clip.x + clip.width;
  for (let y = clip.y; y < clip.y + clip.height; y++) {
    const cy = y + 0.5;
    let count = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = points[i * 2] as number;
      const y0 = points[i * 2 + 1] as number;
      const x1 = points[j * 2] as number;
      const y1 = points[j * 2 + 1] as number;
      if ((y0 <= cy && cy < y1) || (y1 <= cy && cy < y0)) {
        crossings[count++] = x0 + ((cy - y0) / (y1 - y0)) * (x1 - x0);
      }
    }
    if (count < 2) continue;
    const row = crossings.subarray(0, count).sort();
    for (let k = 0; k + 1 < count; k += 2) {
      const a = Math.max(clip.x, Math.ceil((row[k] as number) - 0.5));
      const b = Math.min(right, Math.ceil((row[k + 1] as number) - 0.5));
      if (b > a) visit(y, a, b);
    }
  }
}

/** Per-pixel inside flags (1/0) of a polygon over an integer rect, row-major. */
export function polygonMask(points: readonly number[], rect: Rect): Uint8Array {
  const out = new Uint8Array(Math.max(0, rect.width * rect.height));
  polygonSpans(points, rect, (y, x0, x1) => out.fill(1, (y - rect.y) * rect.width + (x0 - rect.x), (y - rect.y) * rect.width + (x1 - rect.x)));
  return out;
}

/** Paints an integer rect, or the part of it inside `mask`, with an opaque aliased color. */
export function fillRegion(ctx: Context2D, rect: Rect, mask: readonly number[] | null, color: Color | null): void {
  const area = intersectRect(roundRect(rect), canvasRect(ctx));
  if (isEmptyRect(area)) return;
  ctx.save();
  ctx.globalAlpha = 1;
  // A null color clears the region to transparent (upper layers).
  ctx.globalCompositeOperation = color === null ? 'destination-out' : 'source-over';
  ctx.fillStyle = color ?? '#000000';
  if (mask) polygonSpans(mask, area, (y, x0, x1) => ctx.fillRect(x0, y, x1 - x0, 1));
  else ctx.fillRect(area.x, area.y, area.width, area.height);
  ctx.restore();
}

export function renderEraseRegion(ctx: Context2D, op: EraseRegionOp): void {
  fillRegion(ctx, op.rect, op.mask, op.clear ? null : op.color);
}
