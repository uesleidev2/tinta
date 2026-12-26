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
/** Extra room the preview buffers grow by, so a stroke reallocates only a few times however far it travels. */
const GROW_PAD = 256;

/**
 * Live preview of the local in-progress stroke that only rasterizes what changed instead of the whole stroke every
 * frame. Brush strokes are painted segment by segment as smoothing makes them final, plus a provisional last
 * segment, so the preview matches renderOp's committed pixels. Its buffers only cover the area the stroke has
 * reached (grown on demand), so a short stroke on a huge canvas costs no more than on a small one.
 */
export class IncrementalStroke {
  private mask: CoverageMask = new CoverageMask({ x: 0, y: 0, width: 0, height: 0 });
  private surface: Surface | null = null;
  private ctx: Context2D | null = null;
  private dirty: Rect | null = null;
  private readonly rgb: [number, number, number];
  private readonly smoother: StreamingSmoother | null;
  private done = 0;
  private stableSegments = 0;
  private provisional: Rect | null = null;

  static supports(op: StrokeOp): boolean {
    return op.tool !== 'brush' || STREAMING_BRUSHES.has(op.brush);
  }

  constructor(
    private readonly op: StrokeOp,
    private readonly width: number,
    private readonly height: number,
    private readonly env: RenderEnv,
  ) {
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
    this.ensure(region);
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
      const box = this.boundsOf(window, reach);
      if (box) this.ensure(box);
      brush.paint(this.mask, { points: window, count: stable - first, size, seed, indexBase: first, paintFrom: this.stableSegments, lastIndex: -1 });
      dirty = union(dirty, box);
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
    const region = intersectRect(rect, { x: 0, y: 0, width: this.width, height: this.height });
    return isEmptyRect(region) ? null : region;
  }

  /** Grows the mask and preview surface (keeping their contents) so they cover `rect`. */
  private ensure(rect: Rect): void {
    const m = this.mask;
    if (this.surface && rect.x >= m.x && rect.y >= m.y && rect.x + rect.width <= m.x + m.width && rect.y + rect.height <= m.y + m.height) return;
    const wanted = this.surface ? union(rect, { x: m.x, y: m.y, width: m.width, height: m.height })! : rect;
    const pad = Math.max(GROW_PAD, Math.ceil(Math.max(wanted.width, wanted.height) / 2));
    const area = this.clip(inflateRect(wanted, pad));
    if (!area) return;
    const mask = new CoverageMask(area);
    const surface = this.env.createSurface(area.width, area.height);
    const ctx = surfaceContext(surface);
    if (this.surface && m.width > 0 && m.height > 0) {
      for (let y = 0; y < m.height; y++) {
        mask.data.set(m.data.subarray(y * m.width, (y + 1) * m.width), (m.y - area.y + y) * area.width + (m.x - area.x));
      }
      ctx.drawImage(this.surface, m.x - area.x, m.y - area.y);
    }
    this.mask = mask;
    this.surface = surface;
    this.ctx = ctx;
  }

  /** Document-space area repainted since the last call (null when nothing changed). */
  takeDirty(): Rect | null {
    const dirty = this.dirty;
    this.dirty = null;
    return dirty;
  }

  /** Writes `region` of the preview from the stable mask, maxed with `extra` (which covers the region) if given. */
  private blit(region: Rect, extra: CoverageMask | null): void {
    this.ensure(region);
    const ctx = this.ctx!;
    const m = this.mask;
    const image = ctx.createImageData(region.width, region.height);
    const out = image.data;
    const data = this.mask.data;
    const add = extra?.data;
    const [r, g, b] = this.rgb;
    const stride = this.mask.width;
    for (let y = 0; y < region.height; y++) {
      let i = (region.y - m.y + y) * stride + (region.x - m.x);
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
    ctx.putImageData(image, region.x - m.x, region.y - m.y);
    this.dirty = union(this.dirty, region);
  }

  draw(ctx: Context2D): void {
    this.update();
    if (!this.surface) return;
    ctx.save();
    ctx.globalAlpha = this.op.tool === 'eraser' ? 1 : this.op.opacity;
    if (this.op.erase) ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(this.surface, this.mask.x, this.mask.y);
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
