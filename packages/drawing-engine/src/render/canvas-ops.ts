import type { CanvasOp, Color } from '@tinta/shared';
import { surfaceContext } from './context.js';
import { canvasTransformLayout, scaleSkewLayout, type Matrix } from './transform.js';
import type { RenderEnv, Surface } from './types.js';

function blank(env: RenderEnv, width: number, height: number, background: Color | null): Surface {
  const surface = env.createSurface(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  if (background) {
    const ctx = surfaceContext(surface);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, surface.width, surface.height);
  }
  return surface;
}

function drawTransformed(target: Surface, source: Surface, matrix: Matrix, smooth: boolean): void {
  const ctx = surfaceContext(target);
  ctx.save();
  ctx.imageSmoothingEnabled = smooth;
  if (smooth) ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(...matrix);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}

/**
 * Produces the bitmap that replaces `source` after a canvas op. Never mutates `source`.
 * `fillBackground` is false for upper layers, whose new area stays transparent.
 */
export function renderCanvasOp(source: Surface, op: CanvasOp, env: RenderEnv, fillBackground = true): Surface {
  switch (op.kind) {
    case 'new-document':
      return blank(env, op.width, op.height, op.background);
    case 'resize-canvas': {
      const out = blank(env, op.width, op.height, fillBackground ? op.background : null);
      drawTransformed(out, source, [1, 0, 0, 1, Math.round(op.offsetX), Math.round(op.offsetY)], false);
      return out;
    }
    case 'scale-canvas': {
      const layout = scaleSkewLayout(source.width, source.height, op.width, op.height, op.skewX, op.skewY);
      const out = blank(env, layout.width, layout.height, fillBackground ? op.background : null);
      drawTransformed(out, source, layout.matrix, true);
      return out;
    }
    case 'transform-canvas': {
      const layout = canvasTransformLayout(source.width, source.height, op.transform);
      const out = blank(env, layout.width, layout.height, null);
      drawTransformed(out, source, layout.matrix, false);
      return out;
    }
  }
}
