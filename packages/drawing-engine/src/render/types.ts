import type { AssetId } from '@tinta/shared';

export type Surface = HTMLCanvasElement | OffscreenCanvas;
export type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Environment the rasterizers need from the document. */
export interface RenderEnv {
  /** Decoded asset bitmap, or null when it has not arrived/decoded yet. */
  getAsset(id: AssetId): CanvasImageSource | null;
  /** Creates a scratch surface. Callers must not retain it after the call returns. */
  createSurface(width: number, height: number): Surface;
}
