import type { StrokeOp } from '@tinta/shared';
import { parseColor } from './color.js';
import { surfaceContext } from './context.js';
import { CoverageMask } from './mask.js';
import { getStrokeBounds, rasterizeStroke } from './stroke.js';
import { intersectRect, isEmptyRect } from './rect.js';
import type { Context2D, RenderEnv, Surface } from './types.js';

/** Brushes whose coverage is a pure per-pixel max, so re-rasterizing an overlapping tail is idempotent. */
const INCREMENTAL_BRUSHES = new Set<StrokeOp['brush']>(['brush', 'calligraphy-brush', 'calligraphy-pen', 'marker']);
/** Points re-rasterized from the previous update so smoothing stays continuous across updates. */
const OVERLAP_POINTS = 3;
const MAX_AREA = 8_000_000;

/**
 * Live preview of the local in-progress stroke that only rasterizes newly added points, instead of the
 * whole stroke every frame. Final pixels still come from renderOp on commit.
 */
export class IncrementalStroke {
  private readonly mask: CoverageMask;
  private readonly surface: Surface;
  private readonly ctx: Context2D;
  private readonly rgb: [number, number, number];
  private done = 0;

  static supports(op: StrokeOp, width: number, height: number): boolean {
    if (width * height > MAX_AREA) return false;
    return op.tool !== 'brush' || INCREMENTAL_BRUSHES.has(op.brush);
  }

  constructor(
    private readonly op: StrokeOp,
    width: number,
    height: number,
    env: RenderEnv,
  ) {
    this.mask = new CoverageMask({ x: 0, y: 0, width, height });
    this.surface = env.createSurface(width, height);
    this.ctx = surfaceContext(this.surface);
    this.rgb = parseColor(op.color);
  }

  /** Rasterizes points added since the last call. Cheap when nothing changed. */
  update(): void {
    const count = this.op.points.length >> 1;
    if (count === this.done) return;
    const from = Math.max(0, this.done - OVERLAP_POINTS);
    const tail: StrokeOp = { ...this.op, points: this.op.points.slice(from * 2) };
    this.done = count;
    const bounds = getStrokeBounds(tail);
    if (!bounds) return;
    const region = intersectRect(bounds, { x: 0, y: 0, width: this.mask.width, height: this.mask.height });
    if (isEmptyRect(region)) return;
    rasterizeStroke(this.mask, tail);
    const image = this.ctx.createImageData(region.width, region.height);
    const out = image.data;
    const data = this.mask.data;
    const [r, g, b] = this.rgb;
    const stride = this.mask.width;
    for (let y = 0; y < region.height; y++) {
      let i = (region.y + y) * stride + region.x;
      let j = y * region.width * 4;
      for (let x = 0; x < region.width; x++, i++, j += 4) {
        out[j] = r;
        out[j + 1] = g;
        out[j + 2] = b;
        out[j + 3] = Math.round((data[i] as number) * 255);
      }
    }
    this.ctx.putImageData(image, region.x, region.y);
  }

  draw(ctx: Context2D): void {
    this.update();
    ctx.save();
    ctx.globalAlpha = this.op.tool === 'eraser' ? 1 : this.op.opacity;
    if (this.op.erase) ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(this.surface, 0, 0);
    ctx.restore();
  }
}
