import type { DrawOp } from '@tinta/shared';
import { renderAdjust } from './adjust.js';
import { renderAlphaMask } from './alpha-mask.js';
import { renderFill } from './fill.js';
import { renderGradient } from './gradient.js';
import { renderImage } from './image.js';
import { renderEraseRegion } from './region.js';
import { renderSelection } from './selection.js';
import { renderShape } from './shape-render.js';
import { renderStroke } from './stroke.js';
import { renderText } from './text.js';
import type { Context2D, RenderEnv } from './types.js';

/** Rasterizes one DrawOp onto ctx (document bitmap, 1 unit = 1 pixel). Leaves ctx state as it found it. */
export function renderOp(ctx: Context2D, op: DrawOp, env: RenderEnv): void {
  ctx.save();
  try {
    switch (op.kind) {
      case 'stroke':
        renderStroke(ctx, op, env);
        break;
      case 'shape':
        renderShape(ctx, op, env);
        break;
      case 'fill':
        renderFill(ctx, op);
        break;
      case 'text':
        renderText(ctx, op, env);
        break;
      case 'image':
        renderImage(ctx, op, env);
        break;
      case 'selection':
        renderSelection(ctx, op, env);
        break;
      case 'erase-region':
        renderEraseRegion(ctx, op);
        break;
      case 'alpha-mask':
        renderAlphaMask(ctx, op, env);
        break;
      case 'adjust':
        renderAdjust(ctx, op);
        break;
      case 'gradient':
        renderGradient(ctx, op);
        break;
    }
  } finally {
    ctx.restore();
  }
}
