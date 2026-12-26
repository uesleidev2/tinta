import type { ShapeOp } from '@tinta/shared';
import { drawWithOpacity } from './composite.js';
import { canvasRect } from './context.js';
import { flattenPath, isTexturedStyle, renderTexturedPart, type Subpath } from './shape-styles.js';
import { getShapeBounds, SHAPE_MITER_LIMIT, shapeGeometry, shapeLineWidth, tracePath } from './shapes.js';
import type { Context2D, RenderEnv } from './types.js';

export function renderShape(ctx: Context2D, op: ShapeOp, env: RenderEnv): void {
  const geometry = shapeGeometry(op.shape, op.points);
  if (geometry.commands.length === 0) return;
  const fill = geometry.closed ? op.fill : 'none';
  const outline = op.outline;
  if (fill === 'none' && outline === 'none') return;
  const bounds = getShapeBounds(op);
  const clip = canvasRect(ctx);
  const seed = op.seed ?? 0;
  let subpaths: Subpath[] | null = null;
  const flattened = () => (subpaths ??= flattenPath(geometry.commands));
  drawWithOpacity(ctx, env, bounds, op.opacity, (target) => {
    if (fill === 'solid') {
      target.beginPath();
      tracePath(target, geometry.commands);
      target.fillStyle = op.fillColor;
      target.fill('nonzero');
    } else if (isTexturedStyle(fill)) {
      renderTexturedPart(target, env, 'fill', flattened(), fill, op.size, seed, op.fillColor, bounds, clip);
    }
    if (outline === 'solid') {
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
    } else if (isTexturedStyle(outline)) {
      renderTexturedPart(target, env, 'outline', flattened(), outline, op.size, seed, op.outlineColor, bounds, clip);
    }
  });
}
