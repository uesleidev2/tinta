import { createLogger, type ImageOp } from '@tinta/shared';
import { parseColor, type Rgb } from './color.js';
import { surfaceContext } from './context.js';
import { placementMatrix } from './transform.js';
import type { Context2D, RenderEnv, Surface } from './types.js';

const log = createLogger('engine:render');

/** Makes pixels whose RGB exactly equals `color` fully transparent. Returns how many were keyed out. */
export function keyOutColor(data: Uint8ClampedArray, color: Rgb): number {
  const [r, g, b] = color;
  let keyed = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] !== 0) {
      data[i + 3] = 0;
      keyed++;
    }
  }
  return keyed;
}

/** Intrinsic pixel size of a drawable, or null when it cannot be determined. */
export function imageSourceSize(source: CanvasImageSource): { width: number; height: number } | null {
  if ('naturalWidth' in source) return { width: source.naturalWidth, height: source.naturalHeight };
  if ('videoWidth' in source) return { width: source.videoWidth, height: source.videoHeight };
  if ('displayWidth' in source) return { width: source.displayWidth, height: source.displayHeight };
  if ('width' in source && typeof source.width === 'number' && typeof source.height === 'number') {
    return { width: source.width, height: source.height };
  }
  return null;
}

/** Copy of `source` with `color` keyed out, done at native resolution so scaling never blends the key color. */
function keyedCopy(source: CanvasImageSource, width: number, height: number, color: Rgb, env: RenderEnv): Surface {
  const scratch = env.createSurface(width, height);
  const sctx = surfaceContext(scratch);
  sctx.drawImage(source, 0, 0, width, height);
  const image = sctx.getImageData(0, 0, width, height);
  keyOutColor(image.data, color);
  sctx.putImageData(image, 0, 0);
  return scratch;
}

export function renderImage(ctx: Context2D, op: ImageOp, env: RenderEnv): void {
  const asset = env.getAsset(op.asset);
  if (!asset) {
    log.warn('image asset not available; op skipped', { asset: op.asset });
    return;
  }
  const size = imageSourceSize(asset);
  if (!size || size.width <= 0 || size.height <= 0) {
    log.warn('image asset has no usable size; op skipped', { asset: op.asset });
    return;
  }
  if (op.rect.width <= 0 || op.rect.height <= 0) return;
  const source = op.transparentColor ? keyedCopy(asset, size.width, size.height, parseColor(op.transparentColor), env) : asset;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.transform(...placementMatrix(size.width, size.height, op.rect, op.rotation, op.flipX, op.flipY));
  ctx.drawImage(source, 0, 0, size.width, size.height);
  ctx.restore();
}
