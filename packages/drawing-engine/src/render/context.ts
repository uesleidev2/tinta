import type { Context2D, Surface } from './types.js';

export function surfaceContext(surface: Surface): Context2D {
  const ctx = surface.getContext('2d') as Context2D | null;
  if (!ctx) throw new Error('2D canvas context unavailable');
  return ctx;
}

export function canvasRect(ctx: Context2D): { x: number; y: number; width: number; height: number } {
  return { x: 0, y: 0, width: ctx.canvas.width, height: ctx.canvas.height };
}
