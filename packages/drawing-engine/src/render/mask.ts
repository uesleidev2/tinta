import type { Rect } from '@tinta/shared';

let shared = new Float32Array(0);

/**
 * Per-pixel coverage (0..1) over an integer document-space rect. Brushes write coverage here, then the whole
 * stroke is composited once, so a stroke never darkens where it overlaps itself.
 */
export class CoverageMask {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;

  constructor(rect: Rect, data?: Float32Array) {
    this.x = rect.x;
    this.y = rect.y;
    this.width = Math.max(0, rect.width);
    this.height = Math.max(0, rect.height);
    const size = this.width * this.height;
    if (data && data.length < size) throw new Error('mask buffer too small');
    this.data = data ? data.subarray(0, size) : new Float32Array(size);
  }

  /** A zeroed mask backed by a module-wide buffer. Valid until the next acquire. */
  static acquire(rect: Rect): CoverageMask {
    const size = Math.max(0, rect.width) * Math.max(0, rect.height);
    if (shared.length < size) shared = new Float32Array(Math.max(size, shared.length * 2));
    const mask = new CoverageMask(rect, shared);
    mask.data.fill(0);
    return mask;
  }

  get(x: number, y: number): number {
    const lx = x - this.x;
    const ly = y - this.y;
    if (lx < 0 || ly < 0 || lx >= this.width || ly >= this.height) return 0;
    return this.data[ly * this.width + lx] as number;
  }

  /** Keeps the larger coverage. */
  max(x: number, y: number, value: number): void {
    const lx = x - this.x;
    const ly = y - this.y;
    if (lx < 0 || ly < 0 || lx >= this.width || ly >= this.height) return;
    const i = ly * this.width + lx;
    if (value > (this.data[i] as number)) this.data[i] = value > 1 ? 1 : value;
  }

  /** Accumulates coverage like stacked translucent paint (source-over on alpha). */
  over(x: number, y: number, value: number): void {
    const lx = x - this.x;
    const ly = y - this.y;
    if (lx < 0 || ly < 0 || lx >= this.width || ly >= this.height) return;
    const i = ly * this.width + lx;
    const d = this.data[i] as number;
    this.data[i] = d + value * (1 - d);
  }

  /** Sets full coverage on the half-open span [x0, x1) of row y. */
  fillSpan(y: number, x0: number, x1: number): void {
    const ly = y - this.y;
    if (ly < 0 || ly >= this.height) return;
    const a = Math.max(0, x0 - this.x);
    const b = Math.min(this.width, x1 - this.x);
    if (b > a) this.data.fill(1, ly * this.width + a, ly * this.width + b);
  }
}
