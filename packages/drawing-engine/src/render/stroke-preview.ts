import type { Rect, StrokeOp } from '@tinta/shared';
import { BRUSHES } from './brushes/index.js';
import { parseColor } from './color.js';
import { surfaceContext } from './context.js';
import { CoverageMask } from './mask.js';
import { StreamingSmoother } from './points.js';
import { inflateRect, intersectRect, isEmptyRect, pixelRect, pointsBounds } from './rect.js';
import { getStrokeBounds, rasterizeStroke } from './stroke.js';
import type { Context2D, RenderEnv, Surface } from './types.js';

/**
 * Brushes whose segments are painted independently (given their stroke-wide index and the previous segment) with
 * per-pixel max coverage, so painting a stroke a few segments at a time gives exactly the committed pixels.
 */
const STREAMING_BRUSHES = new Set<StrokeOp['brush']>(['brush', 'calligraphy-brush', 'calligraphy-pen', 'marker', 'oil']);
/** Points re-rasterized from the previous update so hard (pencil/eraser) strokes stay continuous. */
const OVERLAP_POINTS = 3;
const MAX_AREA = 8_000_000;

/**
 * Live preview of the local in-progress stroke that only rasterizes what changed instead of the whole stroke every
 * frame. Brush strokes are painted segment by segment as smoothing makes them final, plus a provisional last
 * segment, so the preview matches renderOp's committed pixels.
 */
export class IncrementalStroke {
  private readonly mask: CoverageMask;
  private readonly surface: Surface;
  private readonly ctx: Context2D;
  private readonly rgb: [number, number, number];
  private readonly smoother: StreamingSmoother | null;
  private done = 0;
  private stableSegments = 0;
  private provisional: Rect | null = null;

  static supports(op: StrokeOp, width: number, height: number): boolean {
    if (width * height > MAX_AREA) return false;
    return op.tool !== 'brush' || STREAMING_BRUSHES.has(op.brush);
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
    this.smoother = op.tool === 'brush' ? new StreamingSmoother(Math.max(2, op.size / 4)) : null;
  }

  /** Rasterizes points added since the last call. Cheap when nothing changed. */
  update(): void {
    const count = this.op.points.length >> 1;
    if (count === this.done) return;
    if (this.smoother) this.updateBrush(count);
    else this.updateHard();
    this.done = count;
  }

  private updateHard(): void {
    const from = Math.max(0, this.done - OVERLAP_POINTS);
    const tail: StrokeOp = { ...this.op, points: this.op.points.slice(from * 2) };
    const bounds = getStrokeBounds(tail);
    if (!bounds) return;
    const region = this.clip(bounds);
    if (!region) return;
    rasterizeStroke(this.mask, tail);
    this.blit(region, null);
  }

  private updateBrush(count: number): void {
    const smoother = this.smoother!;
    const brush = BRUSHES[this.op.brush];
    const reach = Math.ceil(brush.reach(this.op.size)) + 1;
    const { size, seed } = this.op;
    const stable = smoother.advance(this.op.points);
    const points = smoother.out.data;
    const segments = Math.max(0, stable - 1);
    let dirty: Rect | null = this.provisional;
    if (segments > this.stableSegments) {
      const first = Math.max(0, this.stableSegments - 1);
      const window = points.subarray(first * 2, stable * 2);
      brush.paint(this.mask, { points: window, count: stable - first, size, seed, indexBase: first, paintFrom: this.stableSegments, lastIndex: -1 });
      dirty = union(dirty, this.boundsOf(window, reach));
      this.stableSegments = segments;
    }
    const lx = this.op.points[count * 2 - 2] as number;
    const ly = this.op.points[count * 2 - 1] as number;
    const first = Math.max(0, stable - 2);
    const tail = new Float64Array((stable - first + (count >= 2 ? 1 : 0)) * 2);
    tail.set(points.subarray(first * 2, stable * 2));
    if (count >= 2) tail.set([lx, ly], (stable - first) * 2);
    const tailCount = tail.length >> 1;
    const last = Math.max(0, stable - 1 + (count >= 2 ? 1 : 0) - 1);
    const paintFrom = count >= 2 ? stable - 1 : 0;
    const box = this.boundsOf(tail.subarray(Math.max(0, tailCount - 2) * 2), reach);
    let transient: CoverageMask | null = null;
    const region = box ? this.clip(box) : null;
    if (region) {
      transient = new CoverageMask(region);
      brush.paint(transient, { points: tail, count: tailCount, size, seed, indexBase: first, paintFrom, lastIndex: last });
    }
    if (dirty) this.blit(dirty, null);
    if (region) this.blit(region, transient);
    this.provisional = region;
  }

  private boundsOf(points: ArrayLike<number>, reach: number): Rect | null {
    const bounds = pointsBounds(points);
    return bounds ? this.clip(pixelRect(inflateRect(bounds, reach))) : null;
  }

  private clip(rect: Rect): Rect | null {
    const region = intersectRect(rect, { x: 0, y: 0, width: this.mask.width, height: this.mask.height });
    return isEmptyRect(region) ? null : region;
  }

  /** Writes `region` of the preview from the stable mask, maxed with `extra` (which covers the region) if given. */
  private blit(region: Rect, extra: CoverageMask | null): void {
    const image = this.ctx.createImageData(region.width, region.height);
    const out = image.data;
    const data = this.mask.data;
    const add = extra?.data;
    const [r, g, b] = this.rgb;
    const stride = this.mask.width;
    for (let y = 0; y < region.height; y++) {
      let i = (region.y + y) * stride + region.x;
      let k = extra ? (region.y + y - extra.y) * extra.width + (region.x - extra.x) : 0;
      let j = y * region.width * 4;
      for (let x = 0; x < region.width; x++, i++, k++, j += 4) {
        let value = data[i] as number;
        if (add) {
          const v = add[k] as number;
          if (v > value) value = v;
        }
        out[j] = r;
        out[j + 1] = g;
        out[j + 2] = b;
        out[j + 3] = Math.round(value * 255);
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

function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
