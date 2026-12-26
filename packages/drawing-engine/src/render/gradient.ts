import type { GradientOp, GradientType, Rect } from '@tinta/shared';
import { forEachPixel } from './adjust-color.js';
import { opArea } from './adjust.js';
import { parseColor } from './color.js';
import type { PixelBuffer } from './flood-fill.js';
import { polygonMask } from './region.js';
import type { Context2D } from './types.js';

/**
 * Gradient position (0 at the start point, 1 at the end and beyond) of the point (px, py), or null when the
 * start and end points coincide. Plain arithmetic and sqrt only, so it is identical on every JS engine.
 */
export function gradientPosition(type: GradientType, points: readonly number[], px: number, py: number): number | null {
  const x1 = points[0] ?? 0;
  const y1 = points[1] ?? 0;
  const dx = (points[2] ?? 0) - x1;
  const dy = (points[3] ?? 0) - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return null;
  const rx = px - x1;
  const ry = py - y1;
  let t: number;
  switch (type) {
    case 'linear':
      t = (rx * dx + ry * dy) / len2;
      break;
    case 'reflected':
      t = Math.abs((rx * dx + ry * dy) / len2);
      break;
    case 'diamond':
      t = (Math.abs(rx * dx + ry * dy) + Math.abs(ry * dx - rx * dy)) / len2;
      break;
    case 'radial':
      t = Math.sqrt((rx * rx + ry * ry) / len2);
      break;
  }
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/**
 * Paints the gradient into `image` over `area` (image coordinates, masked by `inside`), sampling at pixel centers.
 * (`originX`, `originY`) is the document position of the image's top-left pixel.
 */
export function applyGradient(image: PixelBuffer, area: Rect, inside: Uint8Array | null, op: GradientOp, originX = 0, originY = 0): void {
  if (gradientPosition(op.gradient, op.points, 0, 0) === null) return;
  const d = image.data;
  const w = image.width;
  const opacity = op.opacity < 0 ? 0 : op.opacity > 1 ? 1 : op.opacity;
  const [r1, g1, b1] = parseColor(op.color1);
  const [r2, g2, b2] = parseColor(op.color2);
  forEachPixel(image, area, inside, (i) => {
    const pixel = i >> 2;
    const x = pixel % w;
    const y = (pixel - x) / w;
    let t = gradientPosition(op.gradient, op.points, originX + x + 0.5, originY + y + 0.5) as number;
    if (op.mode === 'transparency') {
      if (op.reverse) t = 1 - t;
      d[i + 3] = Math.round((d[i + 3] as number) * (1 - t * opacity));
      return;
    }
    const sr = r1 + (r2 - r1) * t;
    const sg = g1 + (g2 - g1) * t;
    const sb = b1 + (b2 - b1) * t;
    if (opacity >= 1) {
      d[i] = Math.round(sr);
      d[i + 1] = Math.round(sg);
      d[i + 2] = Math.round(sb);
      d[i + 3] = 255;
      return;
    }
    if (opacity <= 0) return;
    const da = (d[i + 3] as number) / 255;
    const oa = opacity + da * (1 - opacity);
    const k = da * (1 - opacity);
    d[i] = Math.round((sr * opacity + (d[i] as number) * k) / oa);
    d[i + 1] = Math.round((sg * opacity + (d[i + 1] as number) * k) / oa);
    d[i + 2] = Math.round((sb * opacity + (d[i + 2] as number) * k) / oa);
    d[i + 3] = Math.round(oa * 255);
  });
}

export function renderGradient(ctx: Context2D, op: GradientOp): void {
  const area = opArea(ctx, op.rect);
  if (!area) return;
  const image = ctx.getImageData(area.x, area.y, area.width, area.height);
  const inside = op.mask ? polygonMask(op.mask, area) : null;
  applyGradient(image, { x: 0, y: 0, width: area.width, height: area.height }, inside, op, area.x, area.y);
  ctx.putImageData(image, area.x, area.y);
}
