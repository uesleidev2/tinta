import type { ShapeOp } from '@tinta/shared';
import { drawWithOpacity } from './composite.js';
import { getShapeBounds, SHAPE_MITER_LIMIT, shapeGeometry, shapeLineWidth, tracePath } from './shapes.js';
import type { Context2D, RenderEnv } from './types.js';

export function renderShape(ctx: Context2D, op: ShapeOp, env: RenderEnv): void {
  const geometry = shapeGeometry(op.shape, op.points);
  if (geometry.commands.length === 0) return;
  const fill = op.fill === 'solid' && geometry.closed;
  const outline = op.outline === 'solid';
  if (!fill && !outline) return;
  drawWithOpacity(ctx, env, getShapeBounds(op), op.opacity, (target) => {
    if (fill) {
      target.beginPath();
      tracePath(target, geometry.commands);
      target.fillStyle = op.fillColor;
      target.fill('nonzero');
    }
    if (outline) {
      const width = shapeLineWidth(op.size);
      target.save();
      // Odd widths centered on a pixel boundary would light two half-covered rows; center them on pixels.
      if (width % 2 === 1) target.translate(0.5, 0.5);
      target.beginPath();
      tracePath(target, geometry.commands);
      target.lineWidth = width;
      target.lineJoin = geometry.join;
      target.lineCap = geometry.closed ? 'butt' : 'round';
      target.miterLimit = SHAPE_MITER_LIMIT;
      target.strokeStyle = op.outlineColor;
      target.stroke();
      target.restore();
    }
  });
}
