import { createLogger, type AlphaMaskOp } from '@tinta/shared';
import { isEmptyRect, roundRect } from './rect.js';
import type { Context2D, RenderEnv } from './types.js';

const log = createLogger('engine:render');

/** Keeps the layer's pixels inside `rect` only as much as the asset's alpha says; outside `rect` is untouched. */
export function renderAlphaMask(ctx: Context2D, op: AlphaMaskOp, env: RenderEnv): void {
  const rect = roundRect(op.rect);
  if (isEmptyRect(rect)) return;
  const image = env.getAsset(op.asset);
  if (!image) {
    log.warn(`alpha-mask asset ${op.asset} is not available`);
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}
